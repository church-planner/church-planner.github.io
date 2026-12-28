import {it,expect} from 'vitest'
import {choirAccess,OPEN_PAGES} from '../src/logic/choirAccess'
it('only includes active singers, band and AVL members',()=>{
  const me={id:'1',status:'member'} as const
  for(const name of ['Band','Singer','Singers','Vocals','AVL','Preachers']){
    const groups=[{name,memberIds:['1']}]
    expect(choirAccess(groups,me)).toBe(name!=='Preachers')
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

it('shows a message that is only a pasted GIPHY link as the picture',()=>{
  for(const link of ['https://media.giphy.com/media/DH1Au7j1gCGxGOkvUm/giphy.gif','https://media0.giphy.com/media/v1.Y2lkPTc5MGI3NjEx/DH1Au7j1gCGxGOkvUm/200.webp?cid=1&rid=200.webp','https://i.giphy.com/DH1Au7j1gCGxGOkvUm.webp','https://giphy.com/stickers/cat-dance-DH1Au7j1gCGxGOkvUm',' https://giphy.com/gifs/DH1Au7j1gCGxGOkvUm\n'])
    expect(gifFor(link)).toBe('DH1Au7j1gCGxGOkvUm')
  for(const not of ['look https://media.giphy.com/media/DH1Au7j1gCGxGOkvUm/giphy.gif','https://media.giphy.com.evil.example/media/DH1Au7j1gCGxGOkvUm/giphy.gif','https://example.com/media/DH1Au7j1gCGxGOkvUm/giphy.gif'])
    expect(gifFor(not)).toBeUndefined()
})

import {fit} from '../src/logic/photo'
it('keeps a photo in shape when shrinking it',()=>{
  expect(fit(4000,3000,1280)).toEqual({width:1280,height:960})
  expect(fit(3000,4000,1280)).toEqual({width:960,height:1280})
  expect(fit(600,400,1280)).toEqual({width:600,height:400})
})

it('gives AVL the whole app and other groups only the open pages',()=>{
  const groups=[{name:'AVL',memberIds:['a']},{name:'Ushers',memberIds:['u']},{name:'Preachers',memberIds:['p']}]
  expect(choirAccess(groups,{id:'a',status:'member'})).toBe(true)
  expect(choirAccess(groups,{id:'u',status:'member'})).toBe(false)
  expect(choirAccess(groups,{id:'p',status:'member'})).toBe(false)
  expect(OPEN_PAGES).toEqual(['','services','people','groups'])
})
