import {it,expect} from 'vitest'
import {clipRange,crop} from '../src/logic/stickers'
import {choirAccess} from '../src/logic/choirAccess'
import {matches,presets,presetFor,popular,personalize} from '../src/logic/presets'
it('round trips the built-in catalog without accepting external image links',()=>{
  expect(presets.length).toBe(914)
  expect(presets.every(s=>presetFor(s.body)===s && (!s.code||/^[a-f0-9_]+$/.test(s.code)))).toBe(true)
  expect(presetFor('[✨ https://example.com]')).toBeUndefined()
  expect(presetFor('[Sticker]')).toBeUndefined()
})
it('finds built-in memes and animations in French',()=>{
  expect(popular.some(s=>matches(s,'mauvais jo'))).toBe(true)
  expect(presets.some(s=>s.code&&matches(s,'danse'))).toBe(true)
})
it('round trips captioned memes and rejects invalid templates',()=>{
  const custom=personalize(presets[16],'On y va 🕺','dance')
  expect(presetFor(custom.body)).toEqual(custom)
  expect(presetFor('[🎨 999 dance Hey]')).toBeUndefined()
})
it('crops landscape and portrait with the same anchor as the editor',()=>{
  expect(crop(800,400,1,50,50)).toEqual([200,0,400,400])
  expect(crop(400,800,2,100,100)).toEqual([200,600,200,200])
})
it('keeps loops inside the selected video',()=>{
  expect(clipRange(10,9,5)).toEqual({start:7,seconds:3})
  expect(clipRange(.5,0,2)).toEqual({start:0,seconds:.5})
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

import {gifBody,gifFor,gifUrl,readGifs} from '../src/logic/gifs'
it('carries GIPHY items by id only and never accepts an address',()=>{
  expect(gifFor(gifBody('mW80FhyDTXyAX1uAb7'))).toBe('mW80FhyDTXyAX1uAb7')
  expect(gifUrl('mW80FhyDTXyAX1uAb7')).toBe('https://media.giphy.com/media/mW80FhyDTXyAX1uAb7/200.webp')
  for(const bad of ['[GIF giphy:https://evil.example/a.gif]','[GIF giphy:../../x]','[GIF giphy:ab]','x [GIF giphy:mW80FhyDTXyAX1uAb7]'])
    expect(gifFor(bad)).toBeUndefined()
})
it('keeps only well-formed search results served by GIPHY',()=>{
  const ok={id:'mW80FhyDTXyAX1uAb7',title:'Scuba',images:{fixed_height_small:{webp:'https://media4.giphy.com/media/v1.abc/mW80FhyDTXyAX1uAb7/100.webp'}}}
  expect(readGifs({data:[ok,{...ok,id:'../x'},{...ok,images:{fixed_height_small:{webp:'https://evil.example/a.webp'}}},{id:7}]}))
    .toEqual([{gif:ok.id,title:'Scuba',thumb:ok.images.fixed_height_small.webp}])
  expect(readGifs(null)).toEqual([])
})
