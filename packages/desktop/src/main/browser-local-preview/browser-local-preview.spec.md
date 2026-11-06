# 内置浏览器本地HTML与下载导航

## 本地HTML读取边界

沿官方a9实现：内置浏览器独立partition先拒绝原始file loader；可信主窗口的主frame只能为自己的guest请求导航。file URL只接纳本机HTML文件，解析真实目录和真实文件，拒绝UNC、磁盘根、隐藏根及目录逃逸。Main进程持有随机签名密钥，派生tcode-html只读URL；资源请求每次复查HMAC签名、目录realpath及文件realpath，拒绝隐藏资源、非法路径段、符号链接逃逸及非GET/HEAD。不把用户目录全树授权给页面，不写持久授权或第二份业务状态。

目录IO异步期间，每guest的导航代际使旧成功/失败结果失效；guest销毁后不加载迟到URL。Renderer只通过IPlatformService.browserViewLoadUrl和preload typed IPC请求准入，不直接给webview额外文件权限。展示和外部浏览器地址可还原源file URL，但还原函数不承担授权。保留TCode原有popup sessionStorage、窗口Host和workspaceIdentity边界，不恢复套餐/账号购买页。

## 下载与恢复地址

真实will-download只向拥有guest的窗口发送webContentsId和URL链；销毁guest解绑Session监听。UI将ERR_FAILED与同guest同URL下载事实关联，事件先后均可收敛；普通网络失败继续显示错误。恢复地址仅在主框架已提交后更新，下载/失败未提交URL不写恢复事实，重挂不能再次下载。地址栏和重试意图可保留用户输入，不伪装已提交页面。

## 验收

隔离模块测试：合法同目录HTML/资源和query/hash；伪造签名、越界/隐藏/非HTML、UNC与非GET拒绝；IPC跨窗口/子frame/错误partition拒绝；迟到IO不覆盖新导航。真实Electron测试：本地HTML按范围读、越界链接/XHR不能读；下载按钮/直接URL各只下载一次，重挂/休眠恢复无重复；普通ERR_FAILED仍显示失败，popup会话存储保持原契约。
