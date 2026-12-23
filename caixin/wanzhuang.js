/*
 * 万桩充电小程序 · 去广告（QuantumultX 重写脚本）
 * 命中接口：https://webapi.wanzhuangkj.com/ad/v1/u/wz_mini_program/list
 * 处理：
 *   1. 清空首页轮播广告位 homepageBottomBanners（美团推广 + 吃喝玩乐入口卡）
 *   2. 清空支付后插页 afterPayImg（淘客导流插屏）
 * 其余字段（移动积分、微信广告组件配置等）原样保留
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
  var changed = false;
  var parts = [];

  var list = data.homepageBottomBanners;
  if (list && list.length) {
    var names = [];
    for (var i = 0; i < list.length; i++) {
      names.push((list[i] && list[i].label) || (list[i] && list[i].adKey) || "未命名");
    }
    data.homepageBottomBanners = [];
    changed = true;
    parts.push("首页轮播 " + list.length + " 条（" + names.join("、") + "）");
  }

  if (data.afterPayImg) {
    var payName = data.afterPayImg.adName || data.afterPayImg.type || "支付后插页";
    data.afterPayImg = null;
    changed = true;
    parts.push("支付后插页（" + payName + "）");
  }

  if (changed) {
    obj.data = data;
    console.log("[WZ] 已清掉：" + parts.join("；"));
    $done({ body: JSON.stringify(obj) });
    return;
  }

  console.log("[WZ] 本次无可清广告");
  $done({});
})();
