/*
 * 携程旅行 App 开屏去广告（QuantumultX 重写脚本）
 * 命中接口：https://m.ctrip.com/restapi/soa2/13916/json/tripAds
 * 处理：只删 templateType 含 SPLASH 的广告（开屏），首页信息流/弹窗广告位原样保留
 * 日志前缀：[CTRIP-ADS]
 */

(function () {
  var raw = $response.body;
  var obj = null;
  try {
    obj = JSON.parse(raw);
  } catch (e) {
    console.log("[CTRIP-ADS] 响应不是 JSON，原样放行");
    $done({});
    return;
  }

  var removed = 0;
  var kept = [];
  var seats = obj.seats;
  if (seats && seats.length) {
    for (var i = 0; i < seats.length; i++) {
      var ads = seats[i].ads;
      if (!ads || !ads.length) {
        continue;
      }
      var keep = [];
      for (var j = 0; j < ads.length; j++) {
        var cm = ads[j].creativeMaterial || {};
        var tpl = cm.templateType || "";
        if (tpl.indexOf("SPLASH") >= 0) {
          removed = removed + 1;
        } else {
          keep.push(ads[j]);
          kept.push(tpl);
        }
      }
      seats[i].ads = keep;
    }
  }

  if (removed > 0) {
    console.log("[CTRIP-ADS] 已清掉开屏广告 " + removed + " 条，保留其他广告 " + kept.length + " 条");
    $done({ body: JSON.stringify(obj) });
    return;
  }

  console.log("[CTRIP-ADS] 本次无开屏广告，模板：" + kept.join(","));
  $done({});
})();
