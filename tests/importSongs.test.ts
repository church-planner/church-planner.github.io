import { describe, expect, it, vi, afterEach } from 'vitest'
import { mergeSongs, needsDetails, playlistSongs, enrichSongs } from '../src/logic/importSongs'
import { trackLink } from '../src/logic/recording'

const id = '7qiZfU4dY1lWllzX7mPBI3'
const other = '0VjIjW4GlUZAMYd2vXMi3b'
const song = { id, name:'Choir song', type:'track', artists:[{name:'Artist'}], album:{images:[{url:'https://i.scdn.co/image/cover'}]} }
const signal = new AbortController().signal
afterEach(() => vi.unstubAllGlobals())

describe('playlist import', () => {
  it('reads every page, handles both item formats and skips duplicates and unsupported items', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({items:[{item:song},{item:null},{item:song}],next:'another'}))
      .mockResolvedValueOnce(Response.json({items:[{track:{...song,id:other}},{item:{...song,type:'episode'}},{item:{...song,is_local:true}}],next:null}))
    vi.stubGlobal('fetch',fetch)
    const result = await playlistSongs(id,'example',signal)
    expect(result.skipped).toBe(4)
    expect(result.songs).toHaveLength(2)
    expect(result.songs[0]).toMatchObject({title:song.name,artist:'Artist',cover:'https://i.scdn.co/image/cover'})
    expect(fetch.mock.calls[1][0]).toContain('offset=3')
    expect(fetch.mock.calls[1][1].headers.Authorization).toBe('Bearer example')
  })
  it('keeps existing arrangement and manual edits on repeated import', async () => {
    vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(Response.json({items:[{item:song}]})))
    const {songs} = await playlistSongs(id,'example',signal)
    const library = [{...songs[0],id:'custom',link:trackLink(id)+'?si=test',title:'Choir title',key:'G',bpm:'80',artist:''}]
    expect(mergeSongs(library,[{...songs[0],key:'C#m',bpm:'96'}])).toEqual({added:0,updated:1})
    expect(mergeSongs(library,songs)).toEqual({added:0,updated:0})
    expect(library[0]).toMatchObject({key:'G',bpm:'80',title:'Choir title',artist:'Artist'})
  })
  it('does not return a partial list on a failed second page', async () => {
    vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(Response.json({items:[{item:song}],next:'another'}))
      .mockResolvedValueOnce(new Response(null,{status:403})))
    await expect(playlistSongs(id,'example',signal)).rejects.toThrow('403')
  })
  it('matches audio details by exact recording even if the batch is out of order', async () => {
    const uuid='ef0e9524-99b3-483c-9690-6abd71e6064d'
    vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(Response.json({items:[{item:{...song,id:other}},{item:song}]}))
      .mockResolvedValueOnce(Response.json({content:[{id:uuid,href:trackLink(id)}]}))
      .mockResolvedValueOnce(Response.json({href:trackLink(id),key:1,mode:0,tempo:95.977})))
    const {songs}=await playlistSongs(id,'example',signal)
    await enrichSongs(songs,signal,()=>{})
    expect(songs[0].key).toBe('')
    expect(songs[1]).toMatchObject({key:'C#m',bpm:'96'})
  })
  it('keeps Spotify authorization tied to the initiating admin', async () => {
    const storage = new Map<string,string>()
    vi.stubGlobal('sessionStorage',{getItem:(k:string)=>storage.get(k),setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)})
    vi.stubGlobal('location',{origin:'https://church-planner.github.io',pathname:'/',search:'',assign:vi.fn()})
    vi.stubGlobal('history',{replaceState:vi.fn()})
    const spotify=await import('../src/spotify')
    await spotify.connectSpotify('admin1',id)
    const redirect = new URL(vi.mocked(location.assign).mock.calls[0][0].toString())
    expect(redirect.origin).toBe('https://accounts.spotify.com')
    expect(redirect.searchParams.get('redirect_uri')).toBe('https://church-planner.github.io/')
    expect(redirect.searchParams.get('client_id')).toBe('e8c87cf44fb141b8ac4510e1bd37b1a1')
    expect(redirect.searchParams.get('scope')).toBe('playlist-read-private')
    expect(redirect.searchParams.get('code_challenge_method')).toBe('S256')
    const state=JSON.parse([...storage.values()][0]).state
    location.search='?state='+state+'&code=test'
    spotify.captureSpotifyReturn()
    expect(spotify.resumeSpotify('admin2')).toBeUndefined()
    expect(spotify.spotifyToken('admin2')).toBe('')
    expect(storage.size).toBe(0)
  })
  it('looks up key and BPM only for songs without them', () => {
    const song=(n:string,key='',bpm='')=>({id:'spotify-'+n,link:trackLink(n.padEnd(22,'a')),title:n,author:'',artist:'',key,bpm,ccli:'',notes:''})
    const todo=needsDetails([song('one','G','90'),song('two','G','')],[song('one'),song('two'),song('three')])
    expect(todo.map(s=>s.title)).toEqual(['two','three'])
  })
})
