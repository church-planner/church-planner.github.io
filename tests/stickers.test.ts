import {it,expect} from 'vitest'
import {clipRange,crop} from '../src/logic/stickers'
import {choirAccess} from '../src/logic/choirAccess'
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
