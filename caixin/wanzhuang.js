/*
 * 万桩充电 · 接口调试脚本（只读不写）
 * 作用：命中 pageConfig 后，把响应内容打到 QX 日志，用于定位广告字段
 * 命中规则：见 caixin/wanzhuang.conf
 * 用法：QX 日志里搜 [WZ]
 */
(function () {
  var url = (typeof $request !== "undefined" && $request && $request.url) || "";
  var body = (typeof $response !== "undefined" && $response && $response.body) || "";

  console.log("[WZ] URL = " + url);
  console.log("[WZ] LEN = " + body.length);
  console.log("[WZ] BODY = " + body.substring(0, 2000));

  if (body) {
    $done({ body: body });
  } else {
    $done({});
  }
})();
