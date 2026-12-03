import axios from 'axios'

const ask = async (q) => {
  const hosts = global.ytApis?.delirius || 'https://api.delirius.online'
  const tries = [
    async () => (await axios.get(`${hosts}/ia/chatgpt`, { params: { q }, timeout: 40000 })).data?.data,
    async () => (await axios.get(`https://text.pollinations.ai/${encodeURIComponent(q)}`, { timeout: 40000, responseType: 'text' })).data
  ]
  for (const t of tries) {
    try { const r = await t(); if (r && typeof r === 'string' && r.trim()) return r.trim() } catch {}
  }
  throw new Error('sin respuesta')
}

let handler = async (m, { text, usedPrefix, command }) => {
  if (!text) throw `*_🪻•Ingrese su petición._*\n*🪼Ejemplo de uso:* ${usedPrefix + command} cómo hacer un gatito con papel`
  try {
    await m.react?.('⏳')
    const reply = await ask(text)
    await m.reply(reply)
    await m.react?.('✅')
  } catch {
    throw `*_⚠️ Error, inténtelo más tarde._*`
  }
}
handler.help = ['openai *<petición>*', 'ia *<petición>*']
handler.tags = ['tools']
handler.command = ['openai', 'chatgpt', 'ia', 'robot', 'ai']
export default handler
