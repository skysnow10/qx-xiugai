/*
 * 万桩充电小程序 · 去广告（QuantumultX 重写脚本）
 * 命中接口：https://webapi.wanzhuangkj.com/ad/v1/u/wz_mini_program/list
 * 处理：只删首页轮播里的美团广告（adKey = MeiTuanYouHuiQuan），其余字段原样保留
 * 日志前缀：[WZ]
 */

(function () {
  var raw = $response.body;
  var obj = null;
  try {
    obj = JSON.parse(raw);
  } catch (e) {
    console.log("[WZ] 响应不是 JSON，原样放行");
    $done({});
    return;
  }

  var data = obj.data || {};
  var list = data.homepageBottomBanners;
  var removed = 0;
  if (list && list.length) {
    var keep = [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i] || {};
      var adKey = item.adKey || "";
      var label = item.label || "";
      var path = item.path || "";
      if (adKey === "MeiTuanYouHuiQuan" || label.indexOf("美团") >= 0 || path.toLowerCase().indexOf("/meituan/") >= 0) {
        removed = removed + 1;
      } else {
        keep.push(item);
      }
    }
    data.homepageBottomBanners = keep;
  }

  if (removed > 0) {
    console.log("[WZ] 已清掉首页美团广告 " + removed + " 条，剩余轮播 " + (data.homepageBottomBanners || []).length + " 条");
    obj.data = data;
    $done({ body: JSON.stringify(obj) });
    return;
  }

  console.log("[WZ] 本次无美团首页广告，轮播 " + (list ? list.length : 0) + " 条");
  $done({});
})();
