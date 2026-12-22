/*
 * QX 重写排错专用：最简脚本，只打日志不做任何事
 * 用途：怀疑“规则识别不到”是脚本引起时，把重写里的脚本地址临时换成它，做 A/B 测试
 * 匹配任何域名都行，例如：
 * ^https:\/\/superapp-public\.kiwa-tech\.com url script-request-header https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/ping.js
 */
if (typeof $request !== "undefined") {
  console.log("[PING] 重写命中: " + $request.url);
}
$done({});
