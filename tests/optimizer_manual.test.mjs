import test from 'node:test';
import assert from 'node:assert/strict';
import { runInContext } from 'node:vm';
import { boot } from '../scripts/devcheck/build_sim.harness.mjs';

async function fixture() {
  const {context,errors}=boot();
  await runInContext('load()',context);
  assert.deepEqual(errors,[]);
  return context;
}

test('local drafts and shared links restore combat inputs and condition coverage', async () => {
  const context=await fixture();
  const result=runInContext(`
    state.wslots[0]=DB.weapons.findIndex(w=>w.mitem==='player_weapon_submachinegun_mpx_t1_v1_named_vendor_roaming');
    state.wactive=0;
    const key=weaponFixedTalent(DB.weapons[state.wslots[0]]).key;
    state.bp.condTier[key]='half';
    const fields=['#p_hit','#p_hs','#p_oc','#p_ar'];
    fields.forEach((id,i)=>$(id).value=String([37,58,0,75][i]));
    const workspace=buildShareDocument({includeWorkspace:true});
    const shared=buildShareDocument();
    const recover=doc=>{
      fields.forEach(id=>$(id).value='100');
      state.bp=bpDefaults();
      const restored=applyBuildFile(doc);
      return {restored,inputs:buildCombatInputs(),tier:state.bp.condTier[key]};
    };
    JSON.stringify({local:recover(workspace),share:recover(shared),draftHasWorkspace:!!workspace.build.folds,shareHasWorkspace:!!shared.build.folds});
  `,context);
  const actual=JSON.parse(result);
  const expected={restored:true,inputs:{hit:37,headshot:58,outcover:0,armorPct:75},tier:'half'};
  assert.deepEqual(actual,{local:expected,share:expected,draftHasWorkspace:true,shareHasWorkspace:false});
});

test('restored builds resolve stable IDs and drop incompatible attachments', async () => {
  const context=await fixture();
  const result=runInContext(`
    const w=DB.weapons.findIndex(w=>w.mitem==='player_weapon_submachinegun_mpx_t1_v1_named_vendor_roaming');
    const swapped=DB.weapons.findIndex((x,i)=>i!==w&&x.type===DB.weapons[w].type);
    const weapon=DB.weapons[w];
    const bad=DB.mods.findIndex((m,i)=>m.slot==='underbarrel'&&!m.exotic&&!wmCands(weapon,'underbarrel').includes(i));
    state.wslots=[w,null,null];
    state.wactive=0;
    state.wmods=[{underbarrel:bad},null,null];
    const doc=buildShareDocument({includeWorkspace:true});
    [DB.weapons[w],DB.weapons[swapped]]=[DB.weapons[swapped],DB.weapons[w]];
    const valid=applyBuildFile(doc);
    JSON.stringify({valid,weapon:DB.weapons[state.wslots[0]].mitem,expected:weapon.mitem,attachment:state.wmods[0],discarded:SAVE_ISSUES.wmods});
  `,context);
  const {valid,weapon,expected,attachment,discarded}=JSON.parse(result);
  assert.equal(valid,true);
  assert.equal(weapon,expected);
  assert.equal(attachment,null);
  assert.equal(discarded,1);
});


test('Turmoil does not turn a damage transfer into single-target damage', async () => {
  const context=await fixture();
  const result=runInContext(`
    const w=DB.weapons.find(w=>!w.exotic&&!weaponFixedTalent(w)&&w.type==='突击步枪');
    const g=GEAR.find(g=>g.mitem==='player_gear_kneepads_l_01_named');
    state.wslots[0]=DB.weapons.indexOf(w);
    state.wactive=0;
    state.slots[5]=g.raw;
    autoFillGear(5);
    const gear=state.slots.map((_,i)=>gearOf(i));
    JSON.stringify([false,true].map(pvp=>{
      state.bp.pvp=pvp;
      const damage=(band)=>{
        state.bp.tiers.bewildered=band;
        return evalBuild(w,gear,{}).BulletDamage;
      };
      return {off:damage('off'),transfer:damage('on')};
    }));
  `,context);
  for(const row of JSON.parse(result))assert.equal(row.transfer,row.off);
});

test('an explicitly selected encounter condition starts off and can be toggled', async () => {
  const context=await fixture();
  const json=runInContext(`
    const rule=gtalRules().find(r=>r.rows?.length&&TALENT_BY_KEY[r.k]&&!combatBlocked(r.k));
    const t=TALENT_BY_KEY[rule.k];
    rule.defaultOff=true;
    state.bp.effects={};
    const initial=combatEnabled(t.key);
    state.bp.effects[t.key]={on:true};
    const selected=combatEnabled(t.key);
    state.bp.effects[t.key]={on:false};
    JSON.stringify({initial,selected,clear:combatEnabled(t.key)});
  `,context);
  assert.deepEqual(JSON.parse(json),{initial:false,selected:true,clear:false});
});
