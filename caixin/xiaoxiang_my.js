/**
 * 小象超市「我的」页 - 商品推荐流清理
 * 命中：POST https://mall.meituan.com/api/c/pit/poi/{poiId}/card/list
 *        (sceneCode = personal_recommend_triplex / entrance = 61)
 * 做法：只清空商品数组，保留 tab 外壳，避免前端读不到结构而报错
 * 注意：首页「猜你喜欢」走的是 sku/guesslike/v3，与本脚本无关
 */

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
  var removed = 0;
  var touched = 0;

  for (var i = 0; i < data.contents.length; i++) {
    var sm = data.contents[i] && data.contents[i].subModule;
    if (!sm || !sm.contents || !sm.contents.length) continue;
    removed += sm.contents.length;
    sm.contents = [];
    if (typeof sm.total === "number") sm.total = 0;
    touched++;
  }

  if (!touched) {
    log("没有可清的商品数组，放行");
    return $done({});
  }

  var out = JSON.stringify(obj);
  log("清理商品 " + removed + " 条 / " + touched + " 个模块，" + before + " → " + out.length + " B");
  return $done({ body: out });
}

run();
