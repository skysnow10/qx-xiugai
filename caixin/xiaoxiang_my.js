/**
 * 小象超市「我的」页 - 商品推荐流清理
 * 命中：POST https://mall.meituan.com/api/c/pit/poi/{poiId}/card/list
 *        (sceneCode = personal_recommend_triplex / entrance = 61)
 *
 * MODE 控制清理力度：
 *   "all" —— 清空 data.contents，整块（标题 + tab + 空态）一起消失（当前）
 *   "sku" —— 只清空 subModule.contents，保留 tab 外壳（会留「暂无商品」空态）
 */

var MODE = "all";
var DEBUG = true;
var TAG = "[XX-MY]";

function log() {
  if (!DEBUG) return;
  var a = Array.prototype.slice.call(arguments);
  a.unshift(TAG);
  console.log(a.join(" "));
}

function run() {
  var body = $response && $response.body;
  if (!body) {
    log("空响应，放行");
    return $done({});
  }

  var obj;
  try {
    obj = JSON.parse(body);
  } catch (e) {
    log("非 JSON（长度 " + body.length + "），放行");
    return $done({});
  }

  var data = obj && obj.data;
  if (!data || !data.contents || !data.contents.length) {
    log("结构不符（无 data.contents），放行");
    return $done({});
  }

  var before = body.length;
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
    log("整块清空 " + modules + " 个模块 / " + removed + " 条商品，" + before + " → " + outAll.length + " B");
    return $done({ body: outAll });
  }

  for (i = 0; i < modules; i++) {
    var s2 = data.contents[i] && data.contents[i].subModule;
    if (!s2 || !s2.contents) continue;
    s2.contents = [];
    if (typeof s2.total === "number") s2.total = 0;
  }
  var outSku = JSON.stringify(obj);
  log("保留外壳，清 " + removed + " 条商品，" + before + " → " + outSku.length + " B");
  return $done({ body: outSku });
}

run();
