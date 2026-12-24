import {it,expect} from 'vitest'
import {matches,stickers,stickerFor,popular} from '../src/logic/stickers'
it('round trips the entire catalog without accepting external image links',()=>{
  expect(stickers.length).toBe(914)
  expect(stickers.every(s=>stickerFor(s.body)===s && (!s.code||/^[a-f0-9_]+$/.test(s.code)))).toBe(true)
  expect(stickerFor('[✨ https://example.com]')).toBeUndefined()
})
it('finds popular memes and animations in French',()=>{
  expect(popular.some(s=>matches(s,'mauvais jo'))).toBe(true)
  expect(stickers.some(s=>s.code&&matches(s,'danse'))).toBe(true)
})

import { personalize } from '../src/logic/stickers'
import { choirAccess } from '../src/logic/choirAccess'
it('round trips customized memes and rejects invalid templates',()=>{
  const custom=personalize(stickers[16],'On y va 🕺','dance')
  expect(stickerFor(custom.body)).toEqual(custom)
  expect(stickerFor('[🎨 999 dance Hey]')).toBeUndefined()
})
it('only includes active singers and band members',()=>{
  const me={id:'1',status:'member'} as const
  for(const name of ['Band','Singer','Singers','Vocals','AVL','Preachers']){
    const groups=[{name,memberIds:['1']}]
    expect(choirAccess(groups,me)).toBe(!['AVL','Preachers'].includes(name))
    expect(choirAccess(groups,{...me,status:'inactive'})).toBe(false)
    expect(choirAccess(groups,{...me,id:'2'})).toBe(false)
  }
})
