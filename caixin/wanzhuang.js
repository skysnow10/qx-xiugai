/*
 * 万桩充电小程序 · 去广告（QuantumultX 重写脚本）
 * 命中接口：https://webapi.wanzhuangkj.com/ad/v1/u/wz_mini_program/list
 * 处理：
 *   1. homepageBottomBanners -> []       清空首页轮播广告位（美团推广 + 吃喝玩乐入口卡）
 *   2. afterPayImg -> null               清掉支付后插页（淘客导流）
 *   3. nativeAdIdList.myBottomAd 删除      让「我的」页底部不去创建微信广告组件
 *   4. showList 去掉 myBottomAd-SHZS      同上，开关列表里也关掉
 *   5. nativeAdIdList.popUpBottomAd 删除   首页弹窗广告，不再创建组件
 *   6. nativeAdIdList.popUpVideoAd 删除    首页弹窗视频广告，同上
 *   7. showList 去掉 popUpBottomAd-SHZS / popUpVideoAd-SHZS
 * 其余字段（其他微信广告位、返回顶部、商城商品、移动积分等）原样保留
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
  var i = 0;

  var list = data.homepageBottomBanners;
  if (list && list.length) {
    var names = [];
    for (i = 0; i < list.length; i++) {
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

  if (data.nativeAdIdList && data.nativeAdIdList.myBottomAd) {
    delete data.nativeAdIdList.myBottomAd;
    changed = true;
    parts.push("我的页底部广告组件 myBottomAd");
  }

  /* ---- 首页弹窗区：弹窗广告 + 弹窗视频广告 ---- */
  var popKeys = ["popUpBottomAd", "popUpVideoAd"];
  var popNames = {
    popUpBottomAd: "首页弹窗广告",
    popUpVideoAd: "首页弹窗视频广告"
  };
  if (data.nativeAdIdList) {
    for (i = 0; i < popKeys.length; i++) {
      if (data.nativeAdIdList[popKeys[i]]) {
        delete data.nativeAdIdList[popKeys[i]];
        changed = true;
        parts.push(popNames[popKeys[i]] + "（nativeAdIdList." + popKeys[i] + "）");
      }
    }
  }
  // 个别版本把弹窗对象直接挂在 data 顶层，一并清掉
  for (i = 0; i < popKeys.length; i++) {
    if (data[popKeys[i]] && typeof data[popKeys[i]] === "object") {
      delete data[popKeys[i]];
      changed = true;
      parts.push(popNames[popKeys[i]] + "（顶层 " + popKeys[i] + "）");
    }
  }

  if (data.showList && data.showList.length) {
    var drop = ["myBottomAd-SHZS", "popUpBottomAd-SHZS", "popUpVideoAd-SHZS"];
    var sl = [];
    var dropped = [];
    var keep = true;
    for (i = 0; i < data.showList.length; i++) {
      keep = true;
      for (var j = 0; j < drop.length; j++) {
        if (data.showList[i] === drop[j]) {
          keep = false;
          dropped.push(drop[j]);
          break;
        }
      }
      if (keep) {
        sl.push(data.showList[i]);
      }
    }
    if (dropped.length) {
      data.showList = sl;
      changed = true;
      parts.push("开关列表去 " + dropped.join("、"));
    }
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
