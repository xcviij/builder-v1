function build(k){
 const Y='#edb62f',YD='#c98f16',SK='#eeb08a',N='#2c3748',BT='#3d3a42',W='#f7f3ea'
 const coat=[
  {bone:'chest',at:[0,1.12,0],size:[.25,.22,.19],color:Y},{bone:'chest',at:[0,.98,.03],size:[.27,.22,.24],color:Y},
  {bone:'hips',shape:'limb',from:[0,.85,.02],to:[0,.56,.01],r0:.275,r1:.315,color:Y},
  {op:'cut',shape:'box',at:[0,.2,0],size:[.5,.27,.5],blend:.03},
 ]
 return k.character({kind:'biped',palm:.06,
  joints:{hips:[0,.72,0],chest:[0,.95,0],neck:[0,1.28,0],head:[0,1.36,.01],armL:[.24,1.2,0],foreL:[.34,.96,0],handL:[.375,.73,.03],legL:[.11,.62,0],shinL:[.115,.36,.02],footL:[.12,.1,0]},
  pieces:[
   {mat:'cloth',blend:.03,detail:.8,noFace:1,parts:k.mirror({bone:'legL',shape:'limb',from:[.11,.62,0],to:[.115,.36,.02],r0:.12,r1:.1,color:N},{bone:'shinL',shape:'limb',from:[.115,.36,.02],to:[.12,.14,0],r0:.1,r1:.09,color:N})},
   {mat:'rubber',blend:.03,detail:.8,noFace:1,parts:k.mirror({bone:'shinL',shape:'limb',from:[.12,.3,.005],to:[.12,.1,0],r0:.108,r1:.095,color:'#2f6b57'},{bone:'footL',at:[.125,.07,.07],size:[.1,.075,.17],color:'#2f6b57'},{op:'cut',shape:'box',at:[.12,-.05,.05],size:[.3,.052,.4],blend:.01})},
   {mat:'rubber',blend:.05,detail:1.2,noFace:1,rough:.5,parts:coat},{mat:'rubber',blend:.05,detail:1,noFace:1,rough:.5,parts:[...k.mirror({bone:'armL',shape:'limb',from:[.24,1.2,0],to:[.34,.96,0],r0:.105,r1:.09,color:Y},{bone:'foreL',shape:'limb',from:[.34,.96,0],to:[.37,.76,.03],r0:.09,r1:.085,color:Y})]},
   {mat:'rubber',blend:.012,detail:1.1,noFace:1,parts:[{bone:'chest',shape:'ring',at:[0,1.29,.0],size:[.13,.05],color:YD},...[1.12,.98,.84].map((y,i)=>({bone:i<2?'chest':'hips',at:[.03,y,[.2,.262,.285][i]],size:[.022,.022,.014],color:'#6b4a1c'})),...k.mirror({bone:'hips',shape:'box',at:[.17,.72,.235],size:[.075,.055,.02],rot:[0,28,0],color:YD},{bone:'foreL',shape:'limb',from:[.367,.785,.026],to:[.372,.755,.03],r0:.095,r1:.095,color:YD})]},
   {mat:'skin',blend:.02,detail:.9,noFace:1,parts:k.mirror({bone:'handL',at:[.378,.69,.035],size:[.05,.062,.045],color:SK},{bone:'handL',shape:'limb',from:[.36,.7,.07],to:[.345,.66,.1],r:.02,color:SK},...[0,1,2].map(i=>({bone:'handL',shape:'limb',from:[.385,.65,.06-.03*i],to:[.38,.6,.065-.03*i],r0:.021,r1:.018,color:SK})))},
   {mat:'skin',blend:.05,detail:1.2,parts:[{bone:'neck',shape:'limb',from:[0,1.26,0],to:[0,1.36,.01],r:.09,color:SK},{bone:'head',at:[0,1.54,.01],size:[.19,.21,.185],color:SK},{bone:'head',at:[0,1.45,.05],size:[.175,.13,.15],color:SK},{bone:'head',at:[0,1.525,.215],size:[.052,.047,.055],color:'#e8987a',blend:.025},...k.mirror({bone:'head',at:[.19,1.52,.0],size:[.03,.05,.035],color:SK,blend:.02},{op:'paint',at:[.115,1.48,.17],size:[.055,.04,.06],color:'#ef9276',soft:.03})]},
   {mat:'hair',blend:.045,detail:1.25,noFace:1,parts:[{bone:'head',at:[0,1.35,.115],size:[.17,.13,.115],color:W},{bone:'head',at:[0,1.24,.13],size:[.11,.13,.085],color:W},...k.mirror({bone:'head',at:[.155,1.42,.05],size:[.055,.12,.09],color:W},{bone:'head',shape:'limb',from:[.015,1.478,.225],to:[.12,1.452,.19],r0:.034,r1:.014,color:W}),{op:'cut',at:[0,1.42,.255],size:[.062,.026,.07],blend:.02}]},
   {mat:'rubber',blend:.03,detail:1.1,noFace:1,parts:[{bone:'head',at:[0,1.68,-.005],size:[.205,.15,.205],color:Y},{op:'cut',shape:'box',at:[0,1.5,0],size:[.4,.12,.4],blend:.01},{bone:'head',at:[0,1.635,-.02],size:[.3,.026,.31],color:Y,blend:.05},{bone:'head',shape:'ring',at:[0,1.665,-.005],size:[.207,.014],color:YD,blend:.01}]},
   {mat:'metal',blend:.005,detail:1.2,noFace:1,parts:[...k.mirror({bone:'head',shape:'ring',at:[.075,1.555,.205],size:[.056,.0065],rot:[90,0,0],color:'#54453a'}),{bone:'head',shape:'limb',from:[-.02,1.56,.212],to:[.02,1.56,.212],r:.006,color:'#54453a'}]}],
  face:{eyes:{at:[.075,1.555,.165],size:[.034,.036,.03],iris:'#3e6f9e',lid:'#e39c78',turn:6},brows:{color:'#f0ebe0',size:.3,width:1.3,gap:1.5},mouth:{at:[0,1.418,.2],width:.095,lip:'#8c4338'}}})
}
