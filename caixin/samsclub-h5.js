/**
 * 山姆去广告 · H5 设置面板
 * 作用：
 *   1) 拦截 m-sams 用户协议 / 隐私摘要页，在 </body> 前注入悬浮按钮 + 设置面板
 *   2) 提供 /__qx_sams_ads 假接口，读写在 Quantumult X 的 $prefs 里
 * 配套：caixin/samsclub.js（按开关清理广告数据）
 */
(function () {
  "use strict";

  var KEY = "sams_ads_conf";
  var url = ($request && $request.url) || "";

  /* ---------- 1. 配置读写假接口（写入走 ?set=，不依赖请求体） ---------- */
  if (url.indexOf("__qx_sams_ads") >= 0) {
    var setVal = null;
    var qi = url.indexOf("?");
    if (qi >= 0) {
      var parts = url.slice(qi + 1).split("&");
      for (var i = 0; i < parts.length; i++) {
        var kv = parts[i].split("=");
        if (kv[0] === "set") {
          try {
            setVal = decodeURIComponent(kv.slice(1).join("="));
          } catch (e) {
            setVal = null;
          }
        }
      }
    }
    if (!setVal) {
      var method = (($request && $request.method) || "GET").toUpperCase();
      if (method === "POST") {
        setVal = ($request && $request.body) || null;
      }
    }
    if (setVal) {
      var okJson = true;
      try {
        JSON.parse(setVal);
      } catch (e) {
        okJson = false;
      }
      if (okJson) {
        $prefs.setValueForKey(setVal, KEY);
      }
      $done({
        status: "HTTP/1.1 200 OK",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ ok: okJson })
      });
      return;
    }
    var conf = $prefs.valueForKey(KEY) || "{}";
    $done({
      status: "HTTP/1.1 200 OK",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: conf
    });
    return;
  }

  /* ---------- 2. HTML 注入 ---------- */
  var body = ($response && $response.body) || "";
  if (body.indexOf("</body>") < 0) {
    $done({});
    return;
  }

  var panel =
    '<style>' +
    '#qxFab{position:fixed;right:18px;bottom:88px;width:52px;height:52px;border-radius:50%;' +
    'background:rgba(0,0,0,.78);color:#fff;font-size:24px;line-height:52px;text-align:center;' +
    'z-index:2147483647;box-shadow:0 4px 16px rgba(0,0,0,.35);user-select:none;' +
    'font-family:-apple-system,sans-serif}' +
    '#qxFab:active{transform:scale(.92)}' +
    '#qxMask{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:2147483646;display:none}' +
    '#qxBox{position:absolute;left:12px;right:12px;bottom:12px;max-height:82vh;overflow:auto;' +
    'background:#fff;border-radius:18px;padding:18px 16px 14px;' +
    "font-family:-apple-system,'PingFang SC',sans-serif;-webkit-overflow-scrolling:touch}" +
    '#qxBox h3{margin:0 0 4px;font-size:17px;color:#111}' +
    '#qxBox p.tip{margin:0 0 14px;font-size:12px;color:#8a8f99;line-height:1.5}' +
    '.qxRow{display:flex;align-items:center;justify-content:space-between;padding:11px 0;' +
    'border-bottom:1px solid #f0f1f3}' +
    '.qxRow:last-of-type{border-bottom:none}' +
    '.qxRow span{font-size:15px;color:#222}' +
    '.qxSw{position:relative;width:48px;height:28px;flex:0 0 48px}' +
    '.qxSw input{position:absolute;opacity:0;width:100%;height:100%;margin:0;z-index:2}' +
    '.qxSw i{position:absolute;inset:0;background:#d9dbe0;border-radius:14px;transition:.2s}' +
    '.qxSw i:after{content:"";position:absolute;width:24px;height:24px;left:2px;top:2px;' +
    'background:#fff;border-radius:50%;transition:.2s;box-shadow:0 1px 3px rgba(0,0,0,.2)}' +
    '.qxSw input:checked + i{background:#0067b1}' +
    '.qxSw input:checked + i:after{transform:translateX(20px)}' +
    '#qxBtns{display:flex;gap:10px;margin-top:16px}' +
    '#qxBtns button{flex:1;height:44px;border:none;border-radius:12px;font-size:15px}' +
    '#qxSave{background:#0067b1;color:#fff}' +
    '#qxClose{background:#f2f3f5;color:#444}' +
    '</style>' +
    '<div id="qxFab">&#9881;</div>' +
    '<div id="qxMask"><div id="qxBox">' +
    "<h3>山姆去广告</h3>" +
    '<p class="tip">改完点保存，回 App 滑动刷新即生效。</p>' +
    '<div id="qxRows"></div>' +
    '<div id="qxBtns"><button id="qxSave">保存</button>' +
    '<button id="qxClose">关闭</button></div>' +
    "</div></div>" +
    "<script>(function(){" +
    "var ITEMS=[['discover_ads','发现页图片广告'],['home_ads','首页楼层广告']," +
    "['home_rec','首页推荐商品'],['search','搜索页热词/榜单']," +
    "['mine_rec','我的页猜你喜欢'],['popups','各类弹窗提示']," +
    "['cart_rec','购物车推荐位'],['nonmember','非会员广告接口']];" +
    "var conf={},rows=document.getElementById('qxRows');" +
    "function draw(){rows.innerHTML='';ITEMS.forEach(function(it){" +
    "var d=document.createElement('div');d.className='qxRow';" +
    "var on=conf[it[0]]!==false;" +
    "d.innerHTML='<span>'+it[1]+'</span><label class=\"qxSw\"><input type=\"checkbox\"'+(on?' checked':'')+" +
    "' data-k=\"'+it[0]+'\"><i></i></label>';rows.appendChild(d);});}" +
    "fetch('/__qx_sams_ads?t='+Date.now()).then(function(r){return r.json()})" +
    ".then(function(c){conf=c||{};draw()}).catch(function(){draw()});" +
    "var fab=document.getElementById('qxFab'),mask=document.getElementById('qxMask');" +
    "function openP(){mask.style.display='block';fab.style.display='none';}" +
    "function closeP(){mask.style.display='none';fab.style.display='block';}" +
    "fab.onclick=openP;" +
    "document.getElementById('qxClose').onclick=closeP;" +
    "mask.onclick=function(e){if(e.target.id==='qxMask')closeP();};" +
    "document.getElementById('qxSave').onclick=function(){" +
    "var ins=rows.querySelectorAll('input[data-k]');var out={};" +
    "for(var i=0;i<ins.length;i++){out[ins[i].getAttribute('data-k')]=ins[i].checked;}" +
    "fetch('/__qx_sams_ads?set='+encodeURIComponent(JSON.stringify(out))+'&t='+Date.now())" +
    ".then(function(){var t=document.createElement('div');" +
    "t.textContent='已保存';t.style.cssText='position:fixed;left:50%;top:44%;transform:translateX(-50%);" +
    "background:rgba(0,0,0,.8);color:#fff;padding:10px 20px;border-radius:10px;z-index:2147483647;font-size:15px';" +
    "document.body.appendChild(t);setTimeout(function(){t.remove()},1200);" +
    "closeP();});};" +
    "})()<\/script>";

  $done({ body: body.replace("</body>", panel + "</body>") });
})();
