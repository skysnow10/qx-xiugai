/**
 * 小象超市 · 营销位清理
 *
 * 命中（同一脚本按 URL 分发）：
 *   1) POST /api/c/pit/poi/{poiId}/card/list          我的页「你可能想买」推荐流
 *   2) GET  /api/c/banner/poi/{poiId}/spot/{spotId}   我的页顶部横幅（默认 spot/7）
 *   3) GET  /api/c/spu/searchtipV2                    首页搜索框热词
 *
 * MODE 只对第 1 项生效：
 *   "all" —— 清空 data.contents，整块（标题 + tab + 空态）一起消失（当前）
 *   "sku" —— 只清空 subModule.contents，保留 tab 外壳（会留「暂无商品」空态）
 */

var MODE = "all";
var DEBUG = true;
var TAG = "[XX-ADS]";
var EN_BANNER = true;
var EN_TIP = true;

function log() {
  if (!DEBUG) return;
  var a = Array.prototype.slice.call(arguments);
  a.unshift(TAG);
  console.log(a.join(" "));
}

function parse() {
  var body = ($response && $response.body) || "";
  if (!body) {
    log("空响应，放行");
    return null;
  }
  try {
    return { obj: JSON.parse(body), len: body.length };
  } catch (e) {
    log("非 JSON（长度 " + body.length + "），放行");
    return null;
  }
}

/* 1 我的页顶部横幅 */
function doBanner() {
  if (!EN_BANNER) {
    log("横幅开关关闭，放行");
    return $done({});
  }
  var p = parse();
  if (!p) return;
  var d = p.obj && p.obj.data;
  if (!d || !d.bannerList) {
    log("横幅结构不符，放行");
    return $done({});
  }
  var n = d.bannerList.length;
  if (!n) {
    log("横幅本来就是空的，放行");
    return $done({});
  }
  d.bannerList = [];
  var out = JSON.stringify(p.obj);
  log("横幅清 " + n + " 条，" + p.len + " → " + out.length + " B");
  return $done({ body: out });
}

/* 2 首页搜索框热词 */
function doTip() {
  if (!EN_TIP) {
    log("热词开关关闭，放行");
    return $done({});
  }
  var p = parse();
  if (!p) return;
  var d = p.obj && p.obj.data;
  if (!d || !d.pageId2TipWordsMap) {
    log("热词结构不符，放行");
    return $done({});
  }
  var n = Object.keys(d.pageId2TipWordsMap).length;
  if (!n) {
    log("热词本来为空，放行");
    return $done({});
  }
  d.pageId2TipWordsMap = {};
  var out = JSON.stringify(p.obj);
  log("搜索热词清 " + n + " 组，" + p.len + " → " + out.length + " B");
  return $done({ body: out });
}

/* 3 我的页「你可能想买」推荐流 */
function doPit() {
  var p = parse();
  if (!p) return;
  var obj = p.obj;
  var data = obj && obj.data;
  if (!data || !data.contents || !data.contents.length) {
    log("结构不符（无 data.contents），放行");
    return $done({});
  }

  var before = p.len;
  var modules = data.contents.length;
  var removed = 0;
  var i;

  for (i = 0; i < modules; i++) {
    var sm = data.contents[i] && data.contents[i].subModule;
    if (sm && sm.contents && sm.contents.length) removed += sm.contents.length;
  }

  if (MODE === "all") {
    data.contents = [];
    var outAll = JSON.stringify(obj);
    log("推荐流整块清空 " + modules + " 个模块 / " + removed + " 条商品，" + before + " → " + outAll.length + " B");
    return $done({ body: outAll });
  }

  for (i = 0; i < modules; i++) {
    var s2 = data.contents[i] && data.contents[i].subModule;
    if (!s2 || !s2.contents) continue;
    s2.contents = [];
    if (typeof s2.total === "number") s2.total = 0;
  }
  var outSku = JSON.stringify(obj);
  log("推荐流保留外壳，清 " + removed + " 条商品，" + before + " → " + outSku.length + " B");
  return $done({ body: outSku });
}

function run() {
  var url = ($request && $request.url) || "";
  if (/\/api\/c\/banner\/poi\/\d+\/spot\/\d+/.test(url)) return doBanner();
  if (/\/api\/c\/spu\/searchtipV2/.test(url)) return doTip();
  if (/\/api\/c\/pit\/poi\/\d+\/card\/list/.test(url)) return doPit();
  log("未覆盖：" + url.replace(/^https?:\/\/[^\/]+/, "").split("?")[0] + "，放行");
  return $done({});
}

run();
