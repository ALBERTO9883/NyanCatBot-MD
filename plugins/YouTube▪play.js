import yts from 'yt-search'
import { ytDownload } from '../lib/ytdownload.js'

const isYtUrl = (t) => /^https?:\/\/(www\.|m\.|music\.)?(youtube\.com|youtu\.be)\/\S+$/i.test(t)
const MAX_SECONDS = 15 * 60

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const wantsVideo = /^(play2|ytv|ytmp4|playvid|video)$/i.test(command)
  if (!text) throw `*Uso:* ${usedPrefix + command} <nombre de la canción o link de YouTube>\n*Ejemplo:* ${usedPrefix + command} Nyan Cat song`

  await m.react?.('⏳')
  try {
    let video
    if (isYtUrl(text.trim())) {
      const id = text.match(/(?:v=|youtu\.be\/|shorts\/)([\w-]{11})/)?.[1]
      video = id ? await yts({ videoId: id }) : null
    } else {
      video = (await yts(text)).videos?.[0]
    }
    if (!video) throw 'No encontré resultados para esa búsqueda.'
    if (video.seconds > MAX_SECONDS) throw `El video dura ${video.timestamp}; el máximo permitido es ${MAX_SECONDS / 60} minutos.`

    await conn.sendMessage(m.chat, {
      image: { url: video.thumbnail },
      caption: `*🎵 ${video.title}*\n\n• *Canal:* ${video.author?.name || '-'}\n• *Duración:* ${video.timestamp}\n• *Vistas:* ${video.views?.toLocaleString?.() || '-'}\n\n_Descargando ${wantsVideo ? 'video' : 'audio'}..._`
    }, { quoted: m })

    const dl = await ytDownload(video.url, wantsVideo ? 'video' : 'audio')
    if (wantsVideo) {
      await conn.sendMessage(m.chat, { video: { url: dl.url }, caption: `*${video.title}*`, mimetype: 'video/mp4' }, { quoted: m })
    } else {
      await conn.sendMessage(m.chat, { audio: { url: dl.url }, mimetype: 'audio/mpeg', fileName: `${video.title}.mp3` }, { quoted: m })
    }
    await m.react?.('✅')
  } catch (e) {
    await m.react?.('❌')
    throw typeof e === 'string' ? e : `*No pude completar la descarga.* ${e?.message || ''}\n_Intenta de nuevo en unos minutos._`
  }
}
handler.help = ['play', 'play2', 'ytmp3', 'ytmp4'].map(v => v + ' <texto|link>')
handler.tags = ['downloader']
handler.command = /^(play|play2|yta|ytmp3|ytv|ytmp4|playvid|audio)$/i
handler.limit = false
export default handler
