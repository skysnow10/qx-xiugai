/**
 * 一汽丰田·丰享汇 账号卡片小组件（Scripting App）
 *
 * 用法：
 * 1. Scripting 里新建一个脚本项目，把本文件内容粘进 widget.tsx
 * 2. 回桌面加 Scripting 小组件 → 长按「编辑小组件」→ 参数里粘 Authorization 的值
 * 3. 参数为空时组件会提示「未填 Authorization」
 *
 * 说明：
 * - 只请求 fxh.ftms.com.cn 的账号类接口（昵称/手机/积分），全程直连，无中转
 * - 车辆油量、续航、门锁、位置来自加密接口，组件拿不到，由 QX 抓包脚本 ftms_vehicle_notify.js 走通知
 * - Authorization 会过期（重新登录会顶掉），组件显示「凭证失效」时重新抓一次再粘
 */

import { VStack, Text, Widget } from 'scripting'

const HOST = 'https://fxh.ftms.com.cn'

const UA =
  'Mozilla/5.0 (Linux; Android 12; M2012K11AC Build/SKQ1.220303.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/134.0.6998.136 Mobile Safari/537.36 XWEB/1340129 MMWEBSDK/20240301 MMWEBID/9871 MicroMessenger/8.0.48.2580(0x28003036) WeChat/arm64 Weixin NetType/WIFI Language/zh_CN ABI/arm64 MiniProgramEnv/android'

function maskPhone(s: string): string {
  return /^1\d{10}$/.test(s) ? s.slice(0, 3) + '****' + s.slice(7) : s
}

async function api(path: string, token: string): Promise<any | null> {
  try {
    const res = await fetch(HOST + path, {
      method: 'GET',
      headers: {
        Authorization: token,
        sessionKey: token,
        'Content-Type': 'application/json',
        'User-Agent': UA,
      },
      timeout: 12,
    })
    const raw = await res.text()
    if (!raw) return null
    return JSON.parse(raw)
  } catch (e) {
    return null
  }
}

function pad(n: number): string {
  return n < 10 ? '0' + n : String(n)
}

async function main() {
  const token = String(Widget.parameter || '').trim()

  if (!token) {
    Widget.present(
      <VStack spacing={6}>
        <Text>丰享汇</Text>
        <Text>未填 Authorization</Text>
        <Text>长按组件 → 编辑小组件 → 参数</Text>
      </VStack>
    )
    return
  }

  const user = await api('/fxh-bff/app/auth/getUserInfo', token)
  const points = await api('/fxh-bff/app/membership/pointsSum', token)

  const authFailed = !!(user && user.success === false)

  let name = '—'
  let mobile = ''
  if (user && user.data) {
    const d = user.data
    name = String(d.name || d.nickName || '车主')
    mobile = maskPhone(String(d.mobile || ''))
  }

  let pts = '—'
  if (points && points.data && points.data.totalPoints !== undefined && points.data.totalPoints !== null) {
    pts = String(points.data.totalPoints)
  }

  const now = new Date()
  const stamp = pad(now.getHours()) + ':' + pad(now.getMinutes())

  Widget.present(
    <VStack spacing={5}>
      <Text>{authFailed ? '丰享汇 · 凭证失效' : '丰享汇'}</Text>
      <Text>{name}</Text>
      <Text>{mobile}</Text>
      <Text>{'积分 ' + pts}</Text>
      <Text>{'更新 ' + stamp}</Text>
      <Text>{authFailed ? '重新抓一次 Authorization' : ''}</Text>
    </VStack>
  )
}

void main()
