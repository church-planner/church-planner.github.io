import {it,expect} from 'vitest'
import {choirAccess} from '../src/logic/choirAccess'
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
