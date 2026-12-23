/*
 * 万桩充电小程序 · 去广告（QuantumultX 重写脚本）
 * 命中接口：https://webapi.wanzhuangkj.com/ad/v1/u/wz_mini_program/list
 * 处理：清空首页轮播广告位 homepageBottomBanners（美团推广 + 吃喝玩乐入口卡）
 * 其余字段（支付后插页、移动积分、微信广告组件配置等）原样保留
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
  var count = list && list.length ? list.length : 0;

  if (count > 0) {
    var names = [];
    for (var i = 0; i < list.length; i++) {
      names.push((list[i] && list[i].label) || (list[i] && list[i].adKey) || "未命名");
    }
    data.homepageBottomBanners = [];
    obj.data = data;
    console.log("[WZ] 已清掉首页轮播广告 " + count + " 条：" + names.join("、"));
    $done({ body: JSON.stringify(obj) });
    return;
  }

  console.log("[WZ] 本次无首页轮播广告");
  $done({});
})();
