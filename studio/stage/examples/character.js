function build(k){
 const O='#e2762f',D='#b9541d',W='#fff1dc',B='#33211f'
 const body=[
  {bone:'hips',at:[0,.42,-.2],size:[.135,.14,.17],color:O},
  {bone:'chest',at:[0,.44,.08],size:[.135,.15,.17],color:O},
  {bone:'neck',shape:'limb',from:[0,.48,.14],to:[0,.62,.2],r0:.1,r1:.085,color:O},
  {op:'paint',at:[0,.4,.22],size:[.085,.19,.1],color:W},{op:'paint',at:[0,.3,0],size:[.08,.05,.24],color:W},
  ...k.mirror(
   {bone:'legL',shape:'limb',from:[.08,.4,-.24],to:[.085,.24,-.2],r0:.088,r1:.05,color:O},
   {bone:'shinL',shape:'limb',from:[.085,.24,-.2],to:[.085,.1,-.28],r0:.048,r1:.032,color:O},
   {bone:'shinL',shape:'limb',from:[.085,.1,-.28],to:[.085,.05,-.26],r0:.032,r1:.034,color:B},
   {bone:'footL',at:[.085,.03,-.235],size:[.042,.03,.06],color:B},
   {bone:'armL',shape:'limb',from:[.08,.38,.15],to:[.08,.2,.14],r0:.07,r1:.04,color:O},
   {bone:'foreL',shape:'limb',from:[.08,.2,.14],to:[.08,.05,.15],r0:.038,r1:.034,color:O},
   {bone:'handL',at:[.08,.03,.17],size:[.042,.03,.055],color:B},
   {op:'paint',at:[.08,.05,.15],size:[.07,.11,.09],color:B,soft:.015}),
  ...[0,1,2].map(i=>({bone:'tail'+(i+1),shape:'limb',from:[[0,.46,-.34],[0,.47,-.48],[0,.52,-.62]][i],to:[[0,.47,-.48],[0,.52,-.62],[0,.62,-.76]][i],r0:[.045,.085,.095][i],r1:[.085,.095,.03][i],color:i==2?W:O})),
 ]
 const head=[
  {bone:'head',at:[0,.72,.22],size:[.15,.135,.14],color:O},
  {bone:'head',at:[0,.665,.35],size:[.068,.05,.11],color:O},
  ...k.mirror({bone:'head',at:[.085,.67,.25],size:[.085,.065,.08],color:W},{op:'paint',at:[.095,.655,.3],size:[.085,.055,.13],color:W}),
  {op:'paint',at:[0,.635,.4],size:[.075,.042,.13],color:W},
 ]
 const ears=k.mirror(
  {bone:'earL',shape:'limb',from:[.09,.82,.2],to:[.125,.965,.185],r0:.058,r1:.012,color:O},
  {op:'cut',at:[.112,.875,.25],size:[.034,.075,.04],blend:.01},
  {op:'paint',at:[.112,.87,.235],size:[.034,.07,.04],color:'#f6d9c3'},
  {op:'paint',at:[.13,.975,.18],size:[.05,.05,.06],color:B})
 return k.character({kind:'quadruped',
  joints:{hips:[0,.43,-.2],chest:[0,.44,.05],neck:[0,.5,.14],head:[0,.64,.2],legL:[.08,.38,-.22],shinL:[.085,.24,-.19],footL:[.085,.06,-.27],armL:[.08,.36,.15],foreL:[.08,.2,.13],handL:[.08,.05,.15],earL:[.09,.82,.2]},
  tail:[[0,.46,-.34],[0,.47,-.48],[0,.52,-.62]],
  loose:{scarf1:{parent:'neck',at:[.07,.55,.26]}},
  pieces:[
   {mat:'fur',blend:.05,detail:1.35,parts:body},{mat:'fur',blend:.05,detail:1.1,parts:[...head]},{mat:'fur',blend:.02,detail:.8,parts:ears,noFace:1},
   {mat:'plain',detail:.4,parts:[{bone:'head',at:[0,.682,.462],size:[.026,.019,.02],color:'#1d1416'}],noFace:1},
   {mat:'wool',blend:.02,detail:1,noFace:1,parts:[{bone:'neck',shape:'ring',at:[0,.575,.185],size:[.1,.034],rot:[20,0,0],color:'#2f74c0'},{bone:'scarf1',shape:'limb',from:[.06,.55,.27],to:[.085,.4,.3],r0:.026,r1:.034,color:'#2f74c0'},{bone:'scarf1',shape:'box',at:[.085,.38,.3],size:[.036,.045,.015],color:'#f4e3b2'}]}],
  face:{eyes:{at:[.07,.745,.325],size:[.036,.042,.03],iris:'#c8741f',lid:'#c9602a',turn:18},brows:{color:'#8a3d17',size:.17},mouth:{at:[0,.636,.42],dir:[0,-.25,1],width:.085,lip:'#4a231d'}},palm:.02})
}
