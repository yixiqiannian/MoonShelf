"""Run with python -m unittest discover -s tests. No third-party accounts needed."""
import hashlib
from io import BytesIO
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock,patch
from urllib.parse import parse_qs,urlsplit
import httpx
from fastapi.testclient import TestClient
from backend import storage, oauth, readers, main
from frontend.serve import Handler

class Proxy(unittest.TestCase):
    def test_client_disconnect_during_response(self):
        # Windows can abort the connection after the headers but before the body.
        for refused in (True,False):
            with self.subTest(refused=refused),patch("frontend.serve.http.client.HTTPConnection") as factory:
                api=factory.return_value
                if refused:
                    api.request.side_effect=ConnectionRefusedError(10061,"API starting")
                else:
                    res=api.getresponse.return_value
                    res.status=200
                    res.getheaders.return_value=[("Content-Length","11")]
                    res.read.side_effect=[b'{"ok":true}',b'']
                client=Mock()
                client.makefile.return_value=BytesIO(b"GET /api/health HTTP/1.0\r\n\r\n")
                client.sendall.side_effect=[None,ConnectionAbortedError(10053,"client disconnected")]
                Handler(client,("127.0.0.1",62769),None)
                self.assertEqual(client.sendall.call_count,2)
                self.assertIn(b" 502 " if refused else b" 200 ",client.sendall.call_args_list[0].args[0])
                api.request.assert_called_once()
                api.close.assert_called_once()

    def test_incomplete_upload_never_forwarded(self):
        client=Mock()
        client.makefile.return_value=BytesIO(b"POST /api/import HTTP/1.0\r\nContent-Length: 20\r\n\r\n{}")
        with patch("frontend.serve.http.client.HTTPConnection") as factory:
            Handler(client,("127.0.0.1",62769),None)
            factory.assert_not_called()
            self.assertIn(b" 400 ",client.sendall.call_args_list[0].args[0])

HEAD={"X-MoonShelf":"1"}
class App(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp=tempfile.TemporaryDirectory()
        cls.original=storage.DATA
        storage.DATA=Path(cls.tmp.name)
        cls.client=TestClient(main.app,headers=HEAD)
        cls.client.__enter__()
        storage.configure("owner","test-123456-phrase")

    @classmethod
    def tearDownClass(cls):
        cls.client.__exit__(None,None,None)
        storage.DATA=cls.original
        cls.tmp.cleanup()

    def setUp(self):
        self.c=self.client
        self.c.cookies.clear()
        self.credentials=dict(username="owner",password="test-123456-phrase",remember=True)
        self.env=patch.dict(os.environ,FEISHU_CLIENT_ID="myapp",FEISHU_CLIENT_SECRET="mysecret",
                        BAIDU_CLIENT_ID="sample",BAIDU_CLIENT_SECRET="sample",WECHAT_TOKEN="",WECHAT_OPENID="")
        self.env.start()
        self.addCleanup(self.env.stop)
        with storage.db() as c:
            for t in ("entries","feeds","states","oauth","sessions"):
                c.execute("DELETE FROM "+t)
        self.session=self.c.post("/api/login",json=self.credentials)
        self.assertEqual(self.session.status_code,200)

    def test_credentials(self):
        cookie=self.session.headers['set-cookie'].lower()
        for attr in ("httponly","samesite=lax","max-age="):
            self.assertIn(attr,cookie)
        self.assertEqual(self.c.get("/api/me").json()['name'],'owner')
        self.assertEqual(self.c.post('/api/logout',json={}).status_code,200)
        self.assertEqual(self.c.get('/api/entries').status_code,401)
        self.assertEqual(self.c.get('/api/export').status_code,401)
        self.assertEqual(self.c.post('/api/login',json={**self.credentials,'password':'invalid'}).status_code,401)
        self.assertEqual(self.c.post('/api/login',json=self.credentials,headers={'Origin':'https://elsewhere.test'}).status_code,403)
        r=self.c.post('/api/login',json={**self.credentials,'remember':False})
        self.assertNotIn("max-age=",r.headers['set-cookie'].lower())

    def test_library(self):
        entry={'url':'https://mp.weixin.qq.com/s/hello?scene=1','title':'微信','body':'这是我的正文','folder':'目录1','tags':'技术'}
        post=lambda data:self.c.post('/api/import',json={'items':[data]})
        self.assertEqual(post(entry).json()['added'],1)
        self.c.patch('/api/entries/1',json={'note':'读到这里','star':True,'later':True})
        self.assertEqual(post({**entry,"url":entry["url"].split("?")[0],"folder":"目录2","body":""}).json()["updated"],1)
        self.assertEqual(self.c.get('/api/search',params={'q':'我的正文'}).json(),[1])
        self.assertEqual(self.c.get('/api/entries/1').json()['note'],'读到这里')
        self.assertEqual(self.c.get('/api/entries/1').json()['folder'],'目录1\n目录2')
        self.assertEqual(self.c.delete('/api/entries/1').status_code,400)
        self.c.patch('/api/entries/1',json={'trash':True})
        self.assertEqual(post(entry).json()['archived'],1)
        self.assertEqual(self.c.get('/api/export').json(),[])
        self.c.patch('/api/entries/1',json={'trash':False})
        data=self.c.get('/api/export').json()
        self.assertEqual(data[0]['body'],entry['body'])
        self.c.patch('/api/entries/1',json={'trash':True})
        self.assertTrue(self.c.delete('/api/entries/1').json()['ok'])
        self.assertEqual(post(data[0]).json()['added'],1)

    def test_batch_validation_and_scope(self):
        valid={'url':'https://pan.baidu.com/disk/main#/index?path=/docs','title':'a.pdf','body':'not allowed','file_id':'100'}
        r=self.c.post('/api/import',json={'items':[valid,{'url':'javascript:alert(0)'}]})
        self.assertEqual(r.status_code,400)
        self.assertEqual(self.c.get('/api/entries').json(),[])
        batch={'items':[valid,{**valid,'file_id':'101','title':'b.pdf'}],'feed':{'target':'/docs','kind':'baidu','recursive':True}}
        self.assertEqual(self.c.post('/api/import',json=batch).json()['added'],2)
        self.assertEqual(self.c.post('/api/import',json=batch).json()['skipped'],2)
        self.assertEqual(self.c.get('/api/entries/1').json()['body'],'')
        self.assertEqual(self.c.get('/api/export').json()[0]['file_id'],'100')
        self.assertEqual(len(self.c.get('/api/sources').json()['feeds']),1)
        self.assertEqual(self.c.delete('/api/feeds/1').status_code,200)
        self.assertEqual(len(self.c.get('/api/entries').json()),2)
        self.assertEqual(self.c.post('/api/scan',json={'kind':'wechat','target':'https://mp.weixin.qq.com.example/s/evil'}).status_code,400)

    def test_article(self):
        article='<html><h1 id="activity-name">示例文章</h1><span id="js_name">笔记</span><div id="js_content"><p>第一段</p><script>BAD</script><p>第二段</p></div></html>'
        with httpx.Client(transport=httpx.MockTransport(lambda _:httpx.Response(200,text=article))) as client:
            data=readers.article(client,'https://mp.weixin.qq.com/s/example')
        self.assertEqual(data['body'],'第一段\n第二段')
        self.assertEqual(data['author'],'笔记')

    def test_auth_code_and_refresh(self):
        res=self.c.post('/api/oauth/feishu/start',json={}).json()
        state=parse_qs(urlsplit(res['url']).query)['state'][0]
        params={'state':state,'code':'short-lived'}
        reply=httpx.Response(200,json={'access_token':'private-access','refresh_token':'rotate-once','expires_in':1})
        with patch('backend.oauth.httpx.post',return_value=reply):
            result=self.c.get('/api/oauth/feishu/callback',params=params,follow_redirects=False)
            self.assertIn("auth=ok",result.headers['location'])
            replay=self.c.get('/api/oauth/feishu/callback',params=params,follow_redirects=False)
            self.assertIn("failed",replay.headers['location'])
        with storage.db() as con:
            raw=con.execute('SELECT secret FROM oauth').fetchone()[0]
            self.assertNotIn(b'private-access',raw)
            self.assertNotIn(b'rotate-once',raw)
        with patch('backend.oauth.httpx.post',return_value=httpx.Response(200,json={'access_token':'new','refresh_token':'new2'})) as renew:
            self.assertEqual(oauth.access('feishu'),'new')
            self.assertEqual(renew.call_args.kwargs['json']['refresh_token'],'rotate-once')
        self.assertTrue(self.c.delete('/api/oauth/feishu').json()['ok'])

    def test_device(self):
        start={'device_code':'secret_device','user_code':'ABC','verification_uri_complete':'https://accounts.feishu.cn/oauth/v1/device/verify?flow_id=sample','interval':5,'expires_in':100}
        with patch("backend.oauth.httpx.post",return_value=httpx.Response(200,json=start)):
            r=self.c.post('/api/oauth/feishu/device',json={})
        self.assertEqual(r.status_code,200)
        self.assertNotIn("secret_device",r.text)
        self.assertTrue(r.json()['image'].startswith("data:image/svg"))
        data={'flow':r.json()['flow']}
        self.assertTrue(self.c.post('/api/oauth/feishu/poll',json=data).json()['pending'])
        ctx=oauth.pending['feishu']
        ctx['check']=0
        with patch("backend.oauth.httpx.post",return_value=httpx.Response(200,json={'access_token':'secret','expires_in':7200})):
            self.assertFalse(self.c.post('/api/oauth/feishu/poll',json=data).json()['pending'])
        self.assertEqual(self.c.post('/api/oauth/feishu/poll',json=data).status_code,409)
        self.assertEqual(oauth.access('feishu'),'secret')

    def test_baidu_qr(self):
        info={'device_code':'private','user_code':'abc','qrcode_url':'http://openapi.baidu.com/device/qrcode/123/abc','interval':5,'expires_in':300}
        with patch("backend.oauth.httpx.get",side_effect=[httpx.Response(200,json=info),httpx.Response(200,content=b'\x89PNG\r\n\x1a\nsample')]) as get:
            r=self.c.post('/api/oauth/baidu/device',json={})
        self.assertTrue(r.json()['image'].startswith('data:image/png'))
        self.assertTrue(get.call_args.args[0].startswith('https://'))
        with patch("backend.oauth.httpx.get",return_value=httpx.Response(200,json={**info,'qrcode_url':'https://other.test/'})):
            self.assertEqual(self.c.post('/api/oauth/baidu/device',json={}).status_code,409)

    def test_collect(self):
        def reply(r):
            if r.url.host=="api.bilibili.com":
                page=r.url.params['pn']
                return httpx.Response(200,json={'code':0,'data':{'medias':[{'title':'Video','bvid':'BV123456789'+page}],'has_more':page=='1'}})
            if r.url.host=="pan.baidu.com":
                folder=r.url.params['dir']
                items=[{'isdir':1,'path':'/top/sub'}] if folder=='/top' else [{'isdir':0,'server_filename':'说明.txt','fs_id':987654321012345678,'path':'/top/sub/说明.txt'}]
                return httpx.Response(200,json={'errno':0,'list':items})
            if 'wiki/v2/spaces/get_node' in r.url.path:
                result={'node':{'node_token':'wiki1','has_child':True,'title':'首页','obj_token':'doc1','obj_type':'docx','space_id':'sid'}}
            elif 'wiki/v2/spaces/sid/nodes' in r.url.path:
                result={'items':[{'node_token':'wiki2','title':'子页','obj_token':'sheet','obj_type':'sheet'}]}
            elif 'drive/v1/files' in r.url.path:
                result={'files':[{'type':'docx','name':'文档','url':'https://test.feishu.cn/docx/doc1','token':'doc1'}]}
            else:
                result={'content':'保存的正文'}
            return httpx.Response(200,json={'code':0,'data':result})
        with httpx.Client(transport=httpx.MockTransport(reply)) as client,patch.object(oauth,'access',return_value='allowed'):
            self.assertEqual(len(readers.bilibili(client,'https://space.bilibili.com/1/favlist?fid=4321')),2)
            docs=readers.Feishu(client,readers.Scan(kind='feishu',target='https://test.feishu.cn/wiki/abc')).scan()
            self.assertEqual(len(docs),2)
            self.assertEqual(docs[0]['body'],'保存的正文')
            self.assertEqual(readers.Feishu(client,readers.Scan(kind='feishu',target='https://test.feishu.cn/drive/folder/abc')).scan()[0]['body'],'保存的正文')
            files=readers.pan(client,readers.Scan(kind='baidu',target='/top'))
            self.assertEqual(files[0]['file_id'],'987654321012345678')
            self.assertEqual(files[0]['folder'],'/top/sub')

    def test_wechat_inbox(self):
        os.environ.update(WECHAT_TOKEN="example",WECHAT_OPENID="owner-id")
        ts=str(storage.now())
        sig=hashlib.sha1("".join(sorted(["example",ts,"xyz"])).encode()).hexdigest()
        params=dict(timestamp=ts,nonce="xyz",signature=sig)
        msg="<xml><FromUserName>owner-id</FromUserName><MsgType>text</MsgType><Content>https://mp.weixin.qq.com/s/demo</Content></xml>"
        def submit(value):
            return self.c.post('/api/wechat/inbox',params=params,content=value)
        self.assertEqual(submit(msg.replace('owner-id','other')).text,'success')
        self.assertEqual(self.c.get('/api/entries').json(),[])
        with patch('backend.readers.scan',return_value={'items':[{'url':'https://mp.weixin.qq.com/s/demo','title':'标题','body':'回调文章'}]}):
            self.assertEqual(submit(msg).text,'success')
        self.assertEqual(self.c.get('/api/entries/1').json()['body'],'回调文章')
        self.assertEqual(len(self.c.get('/api/entries').json()),1)

if __name__=='__main__':
    unittest.main()
