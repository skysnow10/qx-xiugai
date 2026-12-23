/*
 * 每日60秒读懂世界（微信小程序）· 去广告
 * 入口：https://zaobao.authbox.cn/api/v1/config
 *
 * 处理（前端靠 config 里的 unitId 动态创建广告组件，删掉即不创建）：
 *   - data.ads.slots.paper  早报页第 N 条后插入的 custom 广告
 *   - data.ads.slots.hotAll / hotRise / hotSite  热榜页广告
 *   - data.ads.interstitial 插屏（interstitialEvery / interstitialMaxPerLaunch 一并置 0）
 *
 * 不动：rewardedVideo（积分页「看视频得积分」靠它）、VIP 套餐、海报模板、通知时间等全部原样
 * 日志前缀 [ZAOBAO]
 */
var TAG = "[ZAOBAO]";

(function () {
  var body = (typeof $response !== "undefined" && $response && $response.body) ? $response.body : "";
  if (!body) {
    console.log(TAG + " 响应体为空，放行");
    $done({});
    return;
  }

  var obj;
  try {
    obj = JSON.parse(body);
  } catch (e) {
    console.log(TAG + " JSON 解析失败，放行原响应：" + e);
    $done({});
    return;
  }

  var changed = 0;
  try {
    var ads = obj && obj.data && obj.data.ads;
    if (!ads) {
      console.log(TAG + " 未找到 data.ads，可能已清或结构变化，原样放行");
      $done({ body: JSON.stringify(obj) });
      return;
    }

    if (ads.slots) {
      if (clearList("slots.paper", ads.slots.paper)) {
        ads.slots.paper = [];
        changed ++
      }
      var hotKeys = ["hotAll", "hotRise", "hotSite"];
      for (var i = 0; i < hotKeys.length; i++) {
        if (clearList("slots." + hotKeys[i], ads.slots[hotKeys[i]])) {
          ads.slots[hotKeys[i]] = [];
          changed ++
        }
      }
    }

    if (ads.interstitial) {
      console.log(TAG + " 已清插屏 interstitial（原 every=" + ads.interstitialEvery + " maxPerLaunch=" + ads.interstitialMaxPerLaunch + "）");
      ads.interstitial = null;
      ads.interstitialEvery = 0;
      ads.interstitialMaxPerLaunch = 0;
      changed ++
    }

    // rewardedVideo 故意保留：积分页看视频得积分依赖它
  } catch (e2) {
    console.log(TAG + " 清理过程异常，原样放行：" + e2);
    $done({ body: JSON.stringify(obj) });
    return;
  }

  if (changed === 0) {
    console.log(TAG + " 本次无可清广告位");
  } else {
    console.log(TAG + " 去广告完成，共处理 " + changed + " 处，rewardedVideo 已保留");
  }
  $done({ body: JSON.stringify(obj) });
})();

function clearList(name, arr) {
  if (arr && arr.length) {
    var ids = [];
    for (var i = 0; i < arr.length; i++) {
      ids.push(arr[i] && arr[i].unitId ? arr[i].unitId : (arr[i] && arr[i].type ? arr[i].type : "?"));
    }
    console.log(TAG + " 已清 " + name + " 共 " + arr.length + " 条：" + ids.join(", "));
    return true;
  }
  return false;
}
