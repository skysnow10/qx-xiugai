/*
@Name：一汽丰田 车辆状态通知（丰享汇 App 被动解析）
@Desc：只读 App 自己发出的响应，汇总油量/续航/里程/门锁/车窗/停车位置并本地通知；不发请求、不回放、不碰加密
@Author：skysnow10

[rewrite_local]
^https:\/\/appiov\.ftms\.com\.cn\/api\/app\/v1\/iovAgg\/getVehicleCondition url script-analyze-echo-response https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/Scripting/ftms_vehicle_notify.js
^https:\/\/appiov\.ftms\.com\.cn\/api\/app\/v1\/remoteAgg\/vehicle-location\/getGpsInfo url script-analyze-echo-response https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/Scripting/ftms_vehicle_notify.js

[MITM]
hostname = appiov.ftms.com.cn
*/

var KEY_STATE = "ftms_state";
var KEY_LAST = "ftms_last_report";
var DEBUG = true;
var P = "[FTMS]";

try {
  handle();
} catch (e) {
  log("异常 " + e);
}
$done({});

function handle() {
  var url = ($request && $request.url) || "";
  var body = ($response && $response.body) || "";
  if (!body) return;

  var json = null;
  try {
    json = JSON.parse(body);
  } catch (e) {
    return;
  }
  if (!json || !json.data) return;
  if (json.code !== 200 && json.success !== true) return;

  if (url.indexOf("getVehicleCondition") >= 0) {
    saveCondition(json.data);
    maybeNotify();
  } else if (url.indexOf("getGpsInfo") >= 0) {
    saveGps(json.data);
    maybeNotify();
  }
}

function saveCondition(d) {
  var st = load();
  st.oil = num(d.oilRate);
  st.range = num(d.range);
  st.mileage = num(d.totalMileage);
  st.oilWaste = num(d.oilWaste);

  var v = d.vehicleStatusDto || {};
  st.reportTime = v.reportingTime || "";
  st.doors = badItems(v, ["lfrontDoor", "rfrontDoor", "lrearDoor", "rrearDoor", "trunkLid", "foreHold", "skylight"], "close");
  st.windows = badItems(v, ["lfrontWindow", "rfrontWindow", "lrearWindow", "rrearWindow"], "close");
  st.locks = badItems(v, ["lfrontDoorLock", "rfrontDoorLock", "lrearDoorLock", "rrearDoorLock"], "lock");
  st.key = (v.remoteKey && v.remoteKey.describe) || "";
  save(st);
  log("车况已更新 report=" + st.reportTime);
}

function saveGps(d) {
  var st = load();
  st.lat = d.lat || "";
  st.lon = d.lon || "";
  st.gpsTime = d.gpsTime || "";
  save(st);
  log("位置已更新 " + st.lat + "," + st.lon);
}

function maybeNotify() {
  var st = load();
  if (!st.reportTime) return;
  var last = read(KEY_LAST) || "";
  if (last === st.reportTime) return;
  write(KEY_LAST, st.reportTime);

  var head = [];
  if (st.oil !== null) head.push("油量 " + st.oil + "%");
  if (st.range !== null) head.push("续航 " + st.range + "km");
  var subtitle = head.length ? head.join(" ｜ ") : "车况已更新";

  var lines = [];
  var row = [];
  if (st.mileage !== null) row.push("里程 " + st.mileage + "km");
  if (st.oilWaste !== null) row.push("油耗 " + st.oilWaste + "L/100km");
  if (row.length) lines.push(row.join(" ｜ "));

  lines.push("车门 " + (st.doors && st.doors.length ? st.doors.join("、") + " 未关" : "全关") +
    " ｜ 门锁 " + (st.locks && st.locks.length ? st.locks.join("、") + " 未锁" : "已锁") +
    " ｜ 车窗 " + (st.windows && st.windows.length ? st.windows.join("、") + " 未关" : "全关"));

  if (st.lat && st.lon) lines.push("位置 " + round(st.lat, 5) + ", " + round(st.lon, 5));
  if (st.reportTime) lines.push("数据时间 " + st.reportTime);

  notify("丰田车况", subtitle, lines.join("\n"));
}

function badItems(v, keys, okValue) {
  var out = [];
  var i;
  for (i = 0; i < keys.length; i++) {
    var item = v[keys[i]];
    if (!item || typeof item !== "object") continue;
    var value = item.value;
    if (value === undefined || value === null || value === "") continue;
    if (String(value) === okValue) continue;
    out.push(item.title || keys[i]);
  }
  return out;
}

function num(v) {
  if (v === undefined || v === null || v === "") return null;
  var n = Number(v);
  return isNaN(n) ? null : Math.round(n * 10) / 10;
}

function round(v, digits) {
  var n = Number(v);
  if (isNaN(n)) return String(v);
  return n.toFixed(digits);
}

function load() {
  var raw = read(KEY_STATE);
  if (!raw) return {};
  try {
    return JSON.parse(raw) || {};
  } catch (e) {
    return {};
  }
}

function save(obj) {
  write(KEY_STATE, JSON.stringify(obj));
}

function write(key, value) {
  try {
    if (typeof $prefs !== "undefined" && $prefs.setValueForKey) return $prefs.setValueForKey(value, key);
  } catch (e) {}
  try {
    if (typeof $persistentStore !== "undefined") return $persistentStore.write(value, key);
  } catch (e) {}
  return false;
}

function read(key) {
  try {
    if (typeof $prefs !== "undefined" && $prefs.valueForKey) return $prefs.valueForKey(key);
  } catch (e) {}
  try {
    if (typeof $persistentStore !== "undefined") return $persistentStore.read(key);
  } catch (e) {}
  return null;
}

function notify(title, sub, body) {
  try {
    $notify(String(title), String(sub), String(body));
  } catch (e) {}
}

function log(s) {
  if (!DEBUG) return;
  try {
    console.log(P + " " + s);
  } catch (e) {}
}
