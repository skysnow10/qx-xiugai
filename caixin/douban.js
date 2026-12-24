/**
 * 豆瓣移动版 · 去广告（百度网盟插屏）
 * 抓包来源：2026-12-24 HAR（iOS Safari 访问 m.douban.com/search/?query=狩猎）
 *
 * 广告链路（全部由页面 HTML 服务端直出，不走额外的接口）：
 *   1) window.adData["dale_talion_auto_ad"] = {...}
 *        → 素材本体，含 source:"baidu"、brand_name:"百度联盟"、render_mode:"adjs"
 *   2) window.DoubanAdSlots.push("dale_talion_auto_ad") + window.DoubanAdRequest = {...}
 *        → 触发 adjs 加载 asset.doubanio.com/**\/ad.release.js
 *   adjs 拿到素材后，在占位 div#dale_talion_auto_ad 里插 iframe，src 指向
 *   at4.doubanio.com/<随机路径>?sez=...（百度联盟"插屏"模板），并在外层套全屏蒙层与关闭按钮。
 *
 * 做法：把上面两段 <script> 整块删掉 → adjs 不启动、素材不加载 → 插屏 / 蒙层 / 关闭按钮都不出现。
 * 空占位 div#dale_talion_auto_ad 本身高度为 0，保留不动，避免影响布局。
 * 兜底：caixin.conf 里另有
 *   ^https?:\/\/at4\.doubanio\.com\/[a-z0-9]{4,16}\?sez= url reject
 * 万一某个页面模板没被本脚本覆盖，iframe 请求也会被直接拒掉。
 */

var TAG = "[DB-ADS]";

function isAdScript(inner) {
  if (inner.indexOf("window.adData[") >= 0) return true;
  if (inner.indexOf("DoubanAdRequest = {") >= 0) return true;
  return false;
}

function cutAdScripts(html) {
  var re = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
  var out = "";
  var last = 0;
  var removed = 0;
  var m;
  while ((m = re.exec(html)) !== null) {
    if (isAdScript(m[1])) {
      out += html.substring(last, m.index);
      last = m.index + m[0].length;
      removed += m[0].length;
    }
  }
  out += html.substring(last);
  return { body: out, removed: removed };
}

(function () {
  var body = $response.body;
  if (!body || typeof body !== "string") {
    $done({});
    return;
  }
  // 只处理 HTML 文档，静态资源直接放行
  if (body.indexOf("<html") < 0 && body.indexOf("<!DOCTYPE") < 0) {
    $done({});
    return;
  }
  if (body.indexOf("window.adData[") < 0 && body.indexOf("DoubanAdRequest = {") < 0) {
    $done({});
    return;
  }
  var before = body.length;
  var r = cutAdScripts(body);
  if (r.removed <= 0) {
    console.log(TAG + " 命中关键词但没切到 script 块，原样放行");
    $done({});
    return;
  }
  console.log(TAG + " 已删广告启动脚本 " + r.removed + "B（" + before + " → " + r.body.length + "）");
  $done({ body: r.body });
})();
