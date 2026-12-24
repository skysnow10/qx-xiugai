/*
 * 携程旅行 App 开屏 + 弹窗 + 横幅去广告（QuantumultX 重写脚本）
 * 命中接口：https://m.ctrip.com/restapi/soa2/13916/json/tripAds
 * 处理：删 templateType 含 SPLASH（开屏）/ POP_AD（弹窗）/ FEEDS_BANNER（信息流内横幅）/ BANNER_ADS（固定横幅位）的广告
 * 注意：POP_AD 会命中签到领券、会员日这类正规活动弹窗；FEEDS_BANNER / BANNER_ADS 会命中正规活动横幅图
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
        if (tpl.indexOf("SPLASH") >= 0 || tpl.indexOf("POP_AD") >= 0 || tpl.indexOf("FEEDS_BANNER") >= 0 || tpl.indexOf("BANNER_ADS") >= 0) {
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
    console.log("[CTRIP-ADS] 已清掉开屏/弹窗/横幅广告 " + removed + " 条，保留其他广告 " + kept.length + " 条");
    $done({ body: JSON.stringify(obj) });
    return;
  }

  console.log("[CTRIP-ADS] 本次无需清理，模板：" + kept.join(","));
  $done({});
})();
