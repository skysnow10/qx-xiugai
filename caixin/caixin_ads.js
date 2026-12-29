/**
 * 财新 App · 运营位去广告
 * 覆盖接口：https://msgapi.caixin.com/msg_api/annmsg/annlist/
 * 逻辑：删除 position == 1（开屏位）的条目，其余公告原样保留
 *
 * 2026-12-29 抓包实测：该接口下发 2 条 position:1 运营图
 *   15833 元旦活动（跳 cchuodong.caixin.com 活动页）
 *   15725 AI荐读（跳 yaowentab://channelId=186）
 * 两条同属开屏位候选，只删单条会让另一条顶上来，故按 position 整位清理。
 * 新增接口处理时在 route() 里加分支即可，conf 侧挂到同一脚本。
 */

var url = ($request && $request.url) || "";
var raw = ($response && typeof $response.body === "string") ? $response.body : "";

function announceList() {
  var obj;
  try {
    obj = JSON.parse(raw);
  } catch (e) {
    console.log("[CX-ADS] annlist 解析失败，原样放行: " + e);
    $done({});
    return;
  }
  if (!obj || !obj.data || !obj.data.length) {
    $done({});
    return;
  }
  var kept = [];
  var dropped = [];
  for (var i = 0; i < obj.data.length; i++) {
    var item = obj.data[i];
    if (item && Number(item.position) === 1) {
      dropped.push(String(item.id) + ":" + String(item.title || ""));
      continue;
    }
    kept.push(item);
  }
  if (!dropped.length) {
    $done({});
    return;
  }
  obj.data = kept;
  console.log("[CX-ADS] 清开屏位 " + dropped.length + " 条（" + dropped.join(" / ") + "），剩 " + kept.length + " 条");
  $done({ body: JSON.stringify(obj) });
}

function route() {
  if (url.indexOf("/msg_api/annmsg/annlist") > -1) {
    announceList();
    return;
  }
  $done({});
}

route();
