import axios from 'axios'

const TT_URL = /(?:https?:\/\/)?(?:www\.|vm\.|vt\.|m\.)?tiktok\.com\/\S+/i

async function fetchTikTok(url) {
  const delirius = global.ytApis?.delirius || 'https://api.delirius.online'
  const providers = [
    async () => {
      const { data } = await axios.get('https://www.tikwm.com/api/', { params: { url, hd: 1 }, timeout: 25000 })
      const d = data?.data
      if (!d?.play) return null
      const abs = (u) => (u?.startsWith('http') ? u : u ? 'https://www.tikwm.com' + u : null)
      return { video: abs(d.hdplay || d.play), audio: abs(d.music), title: d.title }
    },
    async () => {
      const { data } = await axios.get(`${delirius}/download/tiktok`, { params: { url }, timeout: 25000 })
      const d = data?.data
      const v = d?.meta?.media?.find?.(x => x.type === 'video')?.org || d?.play || d?.video
      return v ? { video: v, audio: d?.music, title: d?.title } : null
    }
  ]
  for (const p of providers) { try { const r = await p(); if (r?.video) return r } catch {} }
  return null
}

const handler = async (m, { conn, text, args, usedPrefix, command }) => {
  const link = (text || '').match(TT_URL)?.[0]
  if (!text) throw `*_📌️ Uso del comando_*\n*${usedPrefix + command}* https://vm.tiktok.com/ZM66Jpk3P/`
  if (!link) throw `🐢 Esto no es un enlace de TikTok`
  await m.react?.('⏳')
  const res = await fetchTikTok(link)
  if (!res) { await m.react?.('❌'); throw `*_Por favor, inténtelo de nuevo más tarde._*` }
  if (/audio/i.test(command) && res.audio) {
    await conn.sendMessage(m.chat, { audio: { url: res.audio }, mimetype: 'audio/mpeg' }, { quoted: m })
  } else {
    await conn.sendMessage(m.chat, { video: { url: res.video }, caption: res.title ? `*${res.title}*` : '*_su video descargado_*' }, { quoted: m })
  }
  await m.react?.('✅')
}
handler.help = ['tiktok <link>']
handler.command = /^(tiktok|tk|ttdl|tiktokdl|tiktoknowm|tt|ttnowm|tiktokaudio)$/i
handler.tags = ['downloader']
export default handler
