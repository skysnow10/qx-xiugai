/**
 * 小象超市 · 营销位清理
 *
 * 一个脚本按 URL 分发，共 15 个入口：
 *   1) GET  /api/c/privatedomain/entrance/getBottomFloat   首页底部企微引流浮层
 *   2) GET  /api/c/popup/v2                                开屏 / 营销弹窗
 *   3) GET  /api/c/spu/searchtipV2                         首页搜索框热词
 *   4) GET  /api/c/banner/poi/{poiId}/spot/{spotId}        我的页顶部横幅
 *   5) POST /api/c/pit/poi/{poiId}/card/list               我的页「你可能想买」推荐流
 *   6) GET  /api/c/malluser/usercenter/templates           我的页 运营位
 *   7) GET  /api/c/personal/center/templates               个人中心 运营位
 *   8) GET  /api/c/mallmember/member/v1/myselfMemberGuideBar  会员引导条
 *   9) GET  /api/c/homepage/{poiId}/home/v3                首页 中部横幅 / 频道模块
 *  10) GET  /api/c/malluser/cart/promotion/recommendItem   购物车 换购推荐（默认关）
 *  11) GET  /api/c/search/hotwords                         搜索页 热词榜
 *  12) GET  /api/c/jigsaw/code/category-banner-500/poi/{id}  分类页 顶部 banner
 *  13) GET  /api/c/jigsaw/code/category-list-search-default-words/poi/{id}  分类页 搜索默认词
 *  14) GET  /api/c/poi/{poiId}/direct/sku/list/v4          搜索页 小象热搜 / 限时尝鲜商品 / 小象热卖榜
 *  15) GET  /api/c/homepage/special/area/spot/{spotId}     首页 新人会员权益区（会员卡 / 新人开卡浮层 / 0元领菜）
 *
 * 会员区清理粒度（第 9 / 15 项共用，2026-12-30 定）：
 *   B 方案 —— home/v3 的 data.growCustomerArea 整块置 null；spot 的 data.memberArea 整块置 null
 *   效果：新人开卡浮层「小象新人49元开卡抵扣券待使用」和会员权益卡一起消失，连带 0 元领菜
 *
 * MODE 只对第 5 项生效：
 *   "all" —— 清空 data.contents 和 data.categoryList，整块消失（当前）
 *   "sku" —— 只清空 subModule.contents，保留 tab 外壳（会留「暂无商品」空态）
 */

var MODE = "all";
var DEBUG = true;
var TAG = "[XX-ADS]";

var EN = {
  floatBar: true,   // 首页底部企微浮层
  popup: true,      // 开屏弹窗
  tip: true,        // 搜索热词
  banner: true,     // 我的页横幅
  pit: true,        // 我的页推荐流
  myOp: true,       // 我的页运营位
  pcOp: true,       // 个人中心运营位
  memberBar: true,  // 会员引导条
  home: true,       // 首页中部横幅 + 频道模块
  cart: false,      // 购物车换购（默认关，怕影响下单）
  hotwords: true,   // 搜索页热词榜（含普通品类词，全清）
  catBanner: true,  // 分类页顶部 banner
  catWords: true,   // 分类页搜索框营销默认词
  direct: true,     // 搜索页 小象热搜 + 限时尝鲜商品 + 小象热卖榜
  spot: true        // 首页新人会员权益区（会员卡 + 新人开卡浮层 + 0元领菜）
};

function log() {
  if (!DEBUG) return;
  var a = Array.prototype.slice.call(arguments);
  a.unshift(TAG);
  console.log(a.join(" "));
}

function parse() {
  var body = ($response && $response.body) || "";
  if (!body) {
    log("空响应，放行");
    return null;
  }
  try {
    return { obj: JSON.parse(body), len: body.length };
  } catch (e) {
    log("非 JSON（长度 " + body.length + "），放行");
    return null;
  }
}

function emit(tag, p, hit) {
  var out = JSON.stringify(p.obj);
  log(tag + " | " + hit + " | " + p.len + " → " + out.length + " B");
  return $done({ body: out });
}

/* 1 首页底部企微引流浮层 */
function doFloat() {
  var p = parse();
  if (!p) return;
  var d = p.obj && p.obj.data;
  if (!d || !d.showFloat) {
    log("底部浮层：本来就没显示，放行");
    return $done({});
  }
  d.showFloat = false;
  delete d.mainPic;
  delete d.clickButtonPic;
  delete d.closeButtonPic;
  delete d.jumpUrl;
  delete d.name;
  d.id = 0;
  return emit("底部浮层", p, "关掉浮层");
}

/* 2 开屏 / 营销弹窗 */
function doPopup() {
  var p = parse();
  if (!p) return;
  var d = p.obj && p.obj.data;
  if (!d || Object.keys(d).length === 0) {
    log("弹窗：本来就是空，放行");
    return $done({});
  }
  p.obj.data = {};
  return emit("弹窗", p, "清空 data");
}

/* 3 搜索框热词 */
function doTip() {
  var p = parse();
  if (!p) return;
  var d = p.obj && p.obj.data;
  if (!d || !d.pageId2TipWordsMap) {
    log("热词：结构不符，放行");
    return $done({});
  }
  var n = Object.keys(d.pageId2TipWordsMap).length;
  if (!n) {
    log("热词：本来为空，放行");
    return $done({});
  }
  d.pageId2TipWordsMap = {};
  return emit("搜索热词", p, "清 " + n + " 组");
}

/* 4 我的页顶部横幅 */
function doBanner() {
  var p = parse();
  if (!p) return;
  var d = p.obj && p.obj.data;
  if (!d || !d.bannerList) {
    log("横幅：结构不符，放行");
    return $done({});
  }
  var n = d.bannerList.length;
  if (!n) {
    log("横幅：本来为空，放行");
    return $done({});
  }
  d.bannerList = [];
  return emit("我的页横幅", p, "清 " + n + " 条");
}

/* 5 我的页「你可能想买」推荐流 */
function doPit() {
  var p = parse();
  if (!p) return;
  var obj = p.obj;
  var data = obj && obj.data;
  if (!data || !data.contents) {
    log("推荐流：结构不符，放行");
    return $done({});
  }

  var modules = data.contents.length;
  var removed = 0;
  var i;

  for (i = 0; i < modules; i++) {
    var sm = data.contents[i] && data.contents[i].subModule;
    if (sm && sm.contents && sm.contents.length) removed += sm.contents.length;
  }

  if (MODE === "all") {
    var tabs = data.categoryList ? data.categoryList.length : 0;
    if (!modules && !tabs) {
      log("推荐流：本来就是空的，放行");
      return $done({});
    }
    data.contents = [];
    if (data.categoryList) data.categoryList = [];
    return emit("推荐流", p, "清 " + modules + " 模块 / " + removed + " 商品 / " + tabs + " tab");
  }

  if (!modules) {
    log("推荐流：无模块，放行");
    return $done({});
  }
  for (i = 0; i < modules; i++) {
    var s2 = data.contents[i] && data.contents[i].subModule;
    if (!s2 || !s2.contents) continue;
    s2.contents = [];
    if (typeof s2.total === "number") s2.total = 0;
  }
  return emit("推荐流(sku)", p, "清 " + removed + " 商品，保留外壳");
}

/* 6 我的页 运营位 */
function doMyOp() {
  var p = parse();
  if (!p) return;
  var m = p.obj && p.obj.data && p.obj.data.operationModule;
  if (!m || !m.serviceList || !m.serviceList.length) {
    log("我的页运营位：无内容，放行");
    return $done({});
  }
  var n = m.serviceList.length;
  m.serviceList = [];
  return emit("我的页运营位", p, "清 " + n + " 项");
}

/* 7 个人中心 运营位 */
function doPcOp() {
  var p = parse();
  if (!p) return;
  var m = p.obj && p.obj.data && p.obj.data.operationModule;
  if (!m || !m.serviceList || !m.serviceList.length) {
    log("个人中心运营位：无内容，放行");
    return $done({});
  }
  var n = m.serviceList.length;
  m.serviceList = [];
  return emit("个人中心运营位", p, "清 " + n + " 项");
}

/* 8 会员引导条 */
function doMemberBar() {
  var p = parse();
  if (!p) return;
  var g = p.obj && p.obj.data && p.obj.data.guideBar;
  if (!g || !g.showBar) {
    log("会员引导条：本来就没显示，放行");
    return $done({});
  }
  g.showBar = false;
  delete g.backPicture;
  delete g.btnPicture;
  delete g.btnJumpUrl;
  delete g.icon;
  return emit("会员引导条", p, "关掉");
}

/* 9 首页 中部横幅 + 频道模块 + 新人会员区 */
function doHome() {
  var p = parse();
  if (!p) return;
  var d = p.obj && p.obj.data;
  if (!d) {
    log("首页主数据：无 data，放行");
    return $done({});
  }
  var hit = [];
  if (d.growCustomerArea && typeof d.growCustomerArea === "object") {
    var ga = d.growCustomerArea.memberArea;
    var gaTitle = String((ga && ga.floatingLayerTitle) || "");
    d.growCustomerArea = null;
    hit.push("新人会员区" + (gaTitle ? "（" + gaTitle + "）" : ""));
  }
  if (d.middleBanner) {
    d.middleBanner = null;
    hit.push("中部横幅");
  }
  if (d.tileModuleV2 && d.tileModuleV2.tileList && d.tileModuleV2.tileList.length) {
    hit.push("频道模块" + d.tileModuleV2.tileList.length);
    d.tileModuleV2.tileList = [];
  }
  if (!hit.length) {
    log("首页主数据：无需改动，放行");
    return $done({});
  }
  return emit("首页主数据", p, hit.join(" + "));
}

/* 15 首页 新人会员权益区（spot/1、spot/2 响应完全相同，只是不同 spot 参数各拉一次） */
function doSpot() {
  var p = parse();
  if (!p) return;
  var d = p.obj && p.obj.data;
  if (!d) {
    log("会员区：无 data，放行");
    return $done({});
  }
  if (!d.memberArea || typeof d.memberArea !== "object") {
    log("会员区：无 memberArea，放行");
    return $done({});
  }
  var title = String(d.memberArea.floatingLayerTitle || "");
  var veg = d.memberArea.memberFreeVegArea && d.memberArea.memberFreeVegArea.memberFreeVegSkuList;
  var vegN = veg && veg.length ? veg.length : 0;
  d.memberArea = null;
  return emit("会员权益区", p,
    "整块清" + (title ? "（浮层：" + title + "）" : "") + (vegN ? " + " + vegN + " 个0元领菜" : ""));
}

/* 10 购物车 换购推荐 */
function doCart() {
  var p = parse();
  if (!p) return;
  var d = p.obj && p.obj.data;
  if (!d || !d.promotionItems || !d.promotionItems.length) {
    log("购物车换购：无内容，放行");
    return $done({});
  }
  var n = d.promotionItems.length;
  d.promotionItems = [];
  return emit("购物车换购", p, "清 " + n + " 件");
}

/* 11 搜索页热词榜 */
function doHotwords() {
  var p = parse();
  if (!p) return;
  var d = p.obj && p.obj.data;
  if (!d || !d.hotWords || !d.hotWords.length) {
    log("搜索热词榜：无内容，放行");
    return $done({});
  }
  var n = d.hotWords.length;
  d.hotWords = [];
  return emit("搜索热词榜", p, "清 " + n + " 条");
}

/* 12 分类页顶部 banner */
function doCatBanner() {
  var p = parse();
  if (!p) return;
  var d = p.obj && p.obj.data;
  if (!d || !d.resourceList || !d.resourceList.length) {
    log("分类页 banner：无内容，放行");
    return $done({});
  }
  var n = d.resourceList.length;
  d.resourceList = [];
  return emit("分类页 banner", p, "清 " + n + " 条");
}

/* 13 分类页搜索框营销默认词 */
function doCatWords() {
  var p = parse();
  if (!p) return;
  var d = p.obj && p.obj.data;
  if (!d || !d.resourceList || !d.resourceList.length) {
    log("分类页默认词：无内容，放行");
    return $done({});
  }
  var n = d.resourceList.length;
  d.resourceList = [];
  return emit("分类页默认词", p, "清 " + n + " 条");
}

/* 14 搜索页「小象热搜」+「限时尝鲜」商品 +「小象热卖榜」 */
function doDirect() {
  var p = parse();
  if (!p) return;
  var d = p.obj && p.obj.data;
  if (!d || !d.allBoardList || !d.allBoardList.length) {
    log("搜索页榜单区：无内容，放行");
    return $done({});
  }
  var n = d.allBoardList.length;
  var names = [];
  var i;
  for (i = 0; i < n; i++) {
    var t = d.allBoardList[i] && d.allBoardList[i].type;
    if (t) names.push(t);
  }
  d.allBoardList = [];
  return emit("搜索页榜单区", p, "清 " + n + " 块（" + names.join(" + ") + "）");
}

function run() {
  var url = ($request && $request.url) || "";

  if (/privatedomain\/entrance\/getBottomFloat/.test(url)) {
    if (!EN.floatBar) return $done({});
    return doFloat();
  }
  if (/\/api\/c\/popup\/v2/.test(url)) {
    if (!EN.popup) return $done({});
    return doPopup();
  }
  if (/\/api\/c\/spu\/searchtipV2/.test(url)) {
    if (!EN.tip) return $done({});
    return doTip();
  }
  if (/\/api\/c\/banner\/poi\/\d+\/spot\/\d+/.test(url)) {
    if (!EN.banner) return $done({});
    return doBanner();
  }
  if (/\/api\/c\/pit\/poi\/\d+\/card\/list/.test(url)) {
    if (!EN.pit) return $done({});
    return doPit();
  }
  if (/\/api\/c\/malluser\/usercenter\/templates/.test(url)) {
    if (!EN.myOp) return $done({});
    return doMyOp();
  }
  if (/\/api\/c\/personal\/center\/templates/.test(url)) {
    if (!EN.pcOp) return $done({});
    return doPcOp();
  }
  if (/myselfMemberGuideBar/.test(url)) {
    if (!EN.memberBar) return $done({});
    return doMemberBar();
  }
  if (/\/api\/c\/homepage\/\d+\/home\/v3/.test(url)) {
    if (!EN.home) return $done({});
    return doHome();
  }
  if (/\/api\/c\/homepage\/special\/area\/spot\/\d+/.test(url)) {
    if (!EN.spot) return $done({});
    return doSpot();
  }
  if (/cart\/promotion\/recommendItem/.test(url)) {
    if (!EN.cart) return $done({});
    return doCart();
  }
  if (/\/api\/c\/search\/hotwords/.test(url)) {
    if (!EN.hotwords) return $done({});
    return doHotwords();
  }
  if (/jigsaw\/code\/category-banner-500/.test(url)) {
    if (!EN.catBanner) return $done({});
    return doCatBanner();
  }
  if (/jigsaw\/code\/category-list-search-default-words/.test(url)) {
    if (!EN.catWords) return $done({});
    return doCatWords();
  }
  if (/\/api\/c\/poi\/\d+\/direct\/sku\/list\/v4/.test(url)) {
    if (!EN.direct) return $done({});
    return doDirect();
  }

  log("未覆盖：" + url.replace(/^https?:\/\/[^\/]+/, "").split("?")[0] + "，放行");
  return $done({});
}

run();
