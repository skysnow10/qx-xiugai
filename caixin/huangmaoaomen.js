/**
 * 皇码澳门 · v.php 列表页广告块清除
 * 页面里 <div class="cont6" id="cont3"> 是广告容器：
 *   <a href="跳转落地页"><img class="ad_img" src="..."></a>
 * 只 reject 素材域会在原位留一个黑框，所以在 HTML 层整块删除
 * @Version 1.0.0
 * @Suitable 皇码澳门 网页版列表页
 */
let b = $response.body || "";
if (b.indexOf('class="cont6"') !== -1) {
  b = b.replace(/<div class="cont6"[^>]*>[\s\S]*?<\/div>/g, "");
}
$done({ body: b });
