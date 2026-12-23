/*
 * 每日60秒读懂世界（微信小程序）· 去广告
 * 入口：https://zaobao.authbox.cn/api/v1/config  +  /api/v1/me
 *
 * 处理（前端靠接口下发的字段决定要不要创建广告组件）：
 *   - config: data.ads.slots.paper / hotAll / hotRise / hotSite  列表内嵌广告（删 unitId 即不创建）
 *   - config: data.ads.interstitial 插屏（interstitialEvery / interstitialMaxPerLaunch 一并置 0）
 *   - me: data.user.benefits.noAds 置 true + data.user.vip.active 置 true（试探：前端可能按会员状态隐藏「我的」页广告）
 *
 * 不动：rewardedVideo（积分页「看视频得积分」靠它）、VIP 套餐、海报模板、通知时间等全部原样
 * 日志前缀 [ZAOBAO]
 */
var TAG = "[ZAOBAO]";

(function () {
  var url = (typeof $request !== "undefined" && $request && $request.url) ? $request.url : "";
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

  if (/\/api\/v1\/me(\?|$)/.test(url)) {
    handleMe(obj);
    return;
  }
  handleConfig(obj);
})();

/* 「我的」页：把 noAds 权益 + 会员状态都置真，看前端到底认哪个 */
function handleMe(obj) {
  try {
    var user = obj && obj.data && obj.data.user;
    if (!user) {
      console.log(TAG + " 未找到 data.user，原样放行");
      $done({ body: JSON.stringify(obj) });
      return;
    }

    if (user.benefits && user.benefits.noAds !== true) {
      user.benefits.noAds = true;
      console.log(TAG + " 已把 benefits.noAds 置 true");
    }

    if (user.vip) {
      if (user.vip.active !== true) {
        user.vip.active = true;
        console.log(TAG + " 已把 vip.active 置 true（原 expireAt=" + user.vip.expireAt + "）");
      } else {
        console.log(TAG + " vip.active 已是 true");
      }
    }
  } catch (e) {
    console.log(TAG + " me 处理异常，原样放行：" + e);
  }
  $done({ body: JSON.stringify(obj) });
}

/* 早报 / 热榜 / 插屏：删掉 config 下发的 unitId */
function handleConfig(obj) {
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
        changed++;
      }
      var hotKeys = ["hotAll", "hotRise", "hotSite"];
      for (var i = 0; i < hotKeys.length; i++) {
        if (clearList("slots." + hotKeys[i], ads.slots[hotKeys[i]])) {
          ads.slots[hotKeys[i]] = [];
          changed++;
        }
      }
    }

    if (ads.interstitial) {
      console.log(TAG + " 已清插屏 interstitial（原 every=" + ads.interstitialEvery + " maxPerLaunch=" + ads.interstitialMaxPerLaunch + "）");
      ads.interstitial = null;
      ads.interstitialEvery = 0;
      ads.interstitialMaxPerLaunch = 0;
      changed++;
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
}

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
