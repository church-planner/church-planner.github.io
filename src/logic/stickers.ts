import { noto } from './noto'
// Keep these labels stable. Older clients and notifications display the readable fallback.
const memes = [
  'On danse !', 'Je prépare un coup', 'PTDR', 'Trop frais',
  'HEIN ?', 'Je pleure', "J’en peux plus", 'Tu es sûr ?',
  'Ambiance !', 'Validé', 'KO', 'Je regarde',
  'Toi là !', 'Bisous', 'Dans ma bulle', 'Qui a écrit ça ?',
  'Mauvais jo',

  'Ça bouge !','Oups','La classe','AAAAH !','On sort !','Fâché','Tranquille','Vraiment ?',
  'Je suis là','MDR','Ça danse','Oh non…','Vu 👀','Le son !','Suspect','Bravo !',
].map((label,cell)=>({label,cell,body:'['+(cell<17?'😼 ':'🐾 ')+label+']',code:'',glyph:'',group:'Memes'}))

export const stickers = memes.concat(noto.map(([code,label,group],i)=>{
  const glyph=String.fromCodePoint(...code.split('_').map(c=>parseInt(c,16)))
  return {code,label,group,glyph,body:'[✨ '+glyph+']',cell:i+memes.length}
}))
const byBody=new Map(stickers.map(s=>[s.body,s]))
// Editorial picks, independent of chat activity.
export const popular = [16,17,18,25,2,20,27,24,0,32,29,22].map(i=>memes[i]).concat(
  stickers.filter(s=>['😂','🤣','😭','💀','🥹','😍','🔥','💃','❤️','👀','🙏','👏','🥳','😎','😅','🤯','😏','😱','🤔','🤡','💯','🙌','🤝','😴'].includes(s.glyph)))
const normalize=(s:string)=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')
const synonyms:Record<string,string>={danse:'danc',dancing:'danc',mdr:'laugh',rire:'laugh',pleure:'cry',coeur:'heart',chien:'dog',singe:'monkey',triste:'sad',bisous:'kiss',fete:'party',chat:'cat',amour:'heart',feu:'fire'}
const keywords=['cat dance','cat','cat laugh','cat','cat','cat cry','cat','cat','cat dance','cat','cat','cat','cat','cat','cat','cat','cat dance','dog dance','monkey','frog','scream','duck dance','dog','capybara','goose','raccoon popcorn','horse laugh','penguin dance','panda','hamster','llama','goat','seal clap']
export function matches(s:Sticker,query:string){
  const q=normalize(query.trim())
  const hay=normalize([s.label,s.group,s.glyph,keywords[s.cell]].join(' '))
  return hay.includes(q)||!!synonyms[q]&&hay.includes(synonyms[q])
}


export type Sticker = typeof stickers[number] & { effect?: string }
export const effects = ['dance','shake','heart','laugh']
export function personalize(base:Sticker, caption:string, effect:string):Sticker {
  const label = Array.from(caption.trim()).slice(0,30).join('')
  return {...base, label, effect, body: '[🎨 '+base.cell+' '+effect+' '+label+']'}
}
export function stickerFor(message:string):Sticker|undefined {
  const match = /^\[🎨 (\d{1,3}) (dance|shake|heart|laugh) ([^\r\n]{1,30})\]$/u.exec(message)
  if (!match) return byBody.get(message)
  const base = stickers[Number(match[1])]
  if (!base) return
  const s = personalize(base,match[3],match[2])
  return s.body===message ? s : undefined
}

export function savedStickers(key: string) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '[]')
    if (Array.isArray(value)) return value.flatMap((v:unknown)=>typeof v==='string' ? stickerFor(v) ?? [] : []) as Sticker[]
  } catch { /* Storage may be disabled in a private browser. */ }
  return []
}
export function remember(key: string, list: Sticker[]) {
  try { localStorage.setItem(key, JSON.stringify(list.map(s => s.body))) } catch { /* optional */ }
}
