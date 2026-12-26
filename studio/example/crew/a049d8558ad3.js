function build(k){
 k.sky({time:'golden',side:35,height:24,clouds:.6})
 const T=k.THREE, quay=(x,z)=>z<-5.2?-3:0
 k.terrain({size:90,height:quay,kind:'stone',color:(x,z)=>{const a=k.noise(Math.floor(x*1.6+ (Math.floor(z*2.2)%2)*.5)*3.1,Math.floor(z*2.2)*1.7);return a>.6?'#a3968a':a>.3?'#94877d':'#b0a294'}})
 // paving joints
 const j=k.mat('#6d6259','stone');for(let i=-12;i<=22;i++){k.add(k.box([26,.012,.03],j,{at:[0,.004,i*.45-5]}))}
 for(let r=0;r<34;r++)for(let c=-20;c<20;c++){if((c*7+r*3)%2)continue;k.add(k.box([.03,.012,.45],j,{at:[c*.62+(r%2)*.31,.004,r*.45-4.78],round:0}))}
 k.add(k.box([44,.5,.7],k.mat('#b9ab9b','stone'),{at:[0,-.1,-5.1],round:.06}),k.box([44,3,.4],k.mat('#7b6f66','stone'),{at:[0,-1.7,-5.35]}))
 k.water({level:-.75,color:'#3f8fa0',deep:'#17465c',at:[0,-66],waves:1})
 // houses
 const hs=[[-8.5,-1.5,.95,'#e6cfa8','#a4493a',2.9],[-9.2,2.8,1.25,'#c97b62','#5b4a52',3.2],[8.6,-1.2,-1,'#9fb7bd','#7c4038',3.1],[9.4,3.3,-1.2,'#ead9b8','#93503c',2.8]]
 for(const [x,z,r,w,ro,h] of hs){const a=k.house({w:3.6,d:3,h,wall:w,roof:ro,lit:1});a.position.set(x,0,z);a.rotation.y=r;k.add(a)}
 // bollards and rope
 const iron=k.mat('#3c3a40','metal');for(const x of[-3.4,.2,3.8]){const b=k.lathe([[.0,.0],[.17,0],[.15,.1],[.11,.2],[.11,.34],[.19,.4],[.19,.48],[.0,.52]],iron);b.position.set(x,.14,-4.95);k.add(b)}
 k.add(k.tube([[-3.4,.45,-4.95],[-2,.2,-4.9],[-.8,.2,-4.95],[.2,.45,-4.95]],.035,k.mat('#c7a877','cloth')))
 // crates, barrels, nets
 const crate=(s,x,y,z,r)=>{const g=k.group_(k.box([s,s,s],k.mat('#a87b4c','wood')));for(const q of[-1,1]){g.add(k.box([s*1.04,s*.12,s*1.04],k.mat('#83592f','wood'),{at:[0,q*s*.42,0]}));g.add(k.box([s*.12,s,s*1.04],k.mat('#83592f','wood'),{at:[q*s*.44,0,0]}))}g.position.set(x,y+s/2,z);g.rotation.y=r;k.add(g)}
 crate(.7,3.6,0,-3.3,.3);crate(.55,4.35,0,-3.05,-.2);crate(.5,3.65,.7,-3.3,.7)
 const bar=k.lathe([[0,0],[.26,0],[.33,.4],[.26,.82],[.22,.82],[.0,.78]],k.mat('#8a5a35','wood'));for(const [x,z] of[[-4.3,-3.2],[-4.95,-2.7]]){const g=k.group_(bar.clone());for(const y of[.14,.68])g.add(k.mesh(new T.TorusGeometry(.3,.018,8,30).rotateX(Math.PI/2),iron,{at:[0,y,0]}));g.position.set(x,0,z);k.add(g)}
 // street lamp
 const lamp=k.group_(k.cylinder(.1,.05,3,iron,{at:[0,1.5,0]}),k.cylinder(.2,.14,.2,iron,{at:[0,.1,0]}));const l=k.lantern({size:.55,power:0});l.position.set(0,3.55,0);lamp.add(l);lamp.position.set(-2.6,0,-3.9);k.add(lamp);k.lamp({at:[-2.6,3.2,-3.9],power:14,reach:9})
 // fishing boat
 const boat=(x,z,s,c,r)=>{const g=new T.Group();const hull=k.sculpt([{shape:'ball',at:[0,.1,0],size:[.75,.62,1.9],color:c},{op:'cut',shape:'box',at:[0,.95,0],size:[2,.6,3],blend:.02},{op:'cut',at:[0,.55,0],size:[.6,.45,1.6],blend:.03},{op:'paint',shape:'box',at:[0,.32,0],size:[1.2,.09,2.6],color:'#f3e6cc'}],{mat:'wood',blend:.02,detail:1.1});g.add(hull,k.cylinder(.05,.03,3.2,k.mat('#6e4c33','wood'),{at:[0,1.7,.25]}));
  const sail=new T.Shape();sail.moveTo(0,0);sail.quadraticCurveTo(.55,1.1,0,2.5);sail.lineTo(-1.5,0);const m=k.mesh(new T.ShapeGeometry(sail,20),k.mat('#f7e8cc','cloth',{double:1,wind:.02}),{at:[0,.75,.2],rot:[0,90,0]});g.add(m);g.position.set(x,-.75,z);g.rotation.y=r;g.scale.setScalar(s);k.add(g);k.animate(t=>{g.position.y=-.72+.06*Math.sin(t*1.1+x);g.rotation.z=.04*Math.sin(t*.9+x);g.rotation.x=.025*Math.sin(t*1.3+x)})}
 boat(1.9,-7.4,1.15,'#b5473c',1.25);boat(-6.5,-11,1.2,'#3d7f8c',.9);boat(9,-19,1.3,'#d8a13d',1.8)
 // headland and lighthouse
 const head=k.group_();for(let i=0;i<6;i++){const r=k.rock({size:3.4-i*.25,seed:i+3,color:'#77736f',flat:.55});r.position.set(i*3-6,-.8,(i%2)*2);head.add(r)}
 const lh=k.lathe([[0,0],[1.15,0],[.8,5.2],[.8,5.25],[1.05,5.3],[1.05,5.5],[0,5.5]],k.mat('#f4ede2','plaster'));lh.position.y=.8;head.add(lh,k.cylinder(1.0,.93,1.1,k.mat('#c4473c','plaster'),{at:[0,3.6,0]}),k.cylinder(.55,.55,1,k.mat('#ffe39a','plain',{glow:3}),{at:[0,6.8,0]}),k.cylinder(.85,.05,.8,k.mat('#c4473c','stone'),{at:[0,7.7,0]}));head.position.set(17,-.7,-36);k.add(head)
 // far hills
 for(let i=0;i<7;i++){const r=k.rock({size:14+3*k.noise(i*3),seed:20+i,color:'#7f8d9a',flat:.35});r.position.set(-60+i*21,-2,-92);k.add(r)}
 // the town behind: a street of houses, a second row up the hill, trees and a church tower
 const town=[[-5.6,9.4,3.1,'#8fb0b5','#7c4038',3.1],[-1.7,10.2,3.24,'#ecd9b4','#54606e',3.7],[2.2,9.6,3.05,'#cf8266','#5b4a52',2.8],[6.1,9.9,3.2,'#e9e2d0','#a4493a',3.3],[-8.2,15.5,3,'#d9b98c','#93503c',3.4],[-3.6,16.5,3.2,'#c9cfc4','#6b4a44',3.2],[.8,16,3.1,'#dba585','#566270',3.6],[5,16.8,3.2,'#efe3c6','#a4493a',3.1],[9.6,15.6,3.3,'#9fb7a4','#7c4038',3.3]]
 for(const [x,z,r,w,ro,h] of town){const up=z>12?2.1:0,a=k.house({w:3.5,d:3,h,wall:w,roof:ro,lit:1});a.position.set(x,up,z);a.rotation.y=r;k.add(a)}
 k.add(k.box([40,2.4,.5],k.mat('#8f8377','stone'),{at:[0,.9,13.2],round:.06}),k.box([40,.3,12],k.mat('#7f9159','earth'),{at:[0,1.95,19.2],round:.05}))
 const tower=k.group_(k.box([1.7,7,1.7],k.mat('#d8cdb8','plaster'),{at:[0,3.5,0]}),k.mesh(new T.ConeGeometry(1.45,2.6,4),k.mat('#566270','stone'),{at:[0,8.3,0],rot:[0,45,0]}),k.box([.5,.9,1.75],k.mat('#5b4a3f','wood'),{at:[0,5.7,0]}));tower.position.set(-11.5,2,21);k.add(tower)
 const trees=[1,2,3].map(i=>k.tree({kind:i%2?'round':'pine',height:3.4+i*.5,seed:i,color:['#6f8a4a','#4f7350','#86984e'][i-1]}));k.scatter(trees,34,r=>[(r()-.5)*46,21+r()*13],{scale:[.8,1.4],seed:6})
 for(let i=0;i<6;i++){const r=k.rock({size:15+3*k.noise(i*5,2),seed:60+i,color:'#7d8f78',flat:.4});r.position.set(-50+i*20,-1,52+5*Math.sin(i*2));k.add(r)}
 // Oskar's bench at the edge, a lunch tin, a net with floats drying on a rack, flower boxes and a string of lamps
 const w1=k.mat(k.tint('Bench','#4f7f8c'),'wood'),bench=k.group_();for(const z of[-.15,0,.15])bench.add(k.box([1.5,.045,.13],w1,{at:[0,.44,z]}));for(const x of[-.62,.62])bench.add(k.box([.07,.44,.4],iron,{at:[x,.22,0]}));bench.position.set(-.3,0,-3.7);k.add(bench)
 const rack=k.group_();for(const x of[-1,1])rack.add(k.cylinder(.05,.04,2,k.mat('#7a5638','wood'),{at:[x,1,0]}));rack.add(k.cylinder(.035,.035,2.2,k.mat('#7a5638','wood'),{at:[0,1.95,0],rot:[0,0,90]}));const cord=k.mat('#cdb488','cloth');
 for(let i=0;i<=12;i++){const x=-.95+i*.158;rack.add(k.tube([[x,1.95,0],[x*.96,1.2,.07*Math.sin(i)],[x*.9,.55+.12*Math.sin(i*1.3),0]],.007,cord))}for(let j=0;j<7;j++)rack.add(k.tube([[-.93,1.75-j*.17,0],[0,1.6-j*.17,.05],[.93,1.75-j*.17,0]],.006,cord))
 for(const [x,c]of[[-.7,'#d8553f'],[-.1,'#e9c46a'],[.5,'#3f8f98']])rack.add(k.ball(.1,k.mat(c,'rubber'),{at:[x,1.8,.09]}));rack.position.set(-6.1,0,-1.9);rack.rotation.y=.9;k.add(rack)
 for(const [x,z,r]of[[-6.9,.9,1.1],[6.9,.6,-1.1]]){const g=k.group_(k.box([.9,.3,.32],k.mat('#8a5c3c','wood'),{at:[0,.15,0]}));for(let i=0;i<9;i++){const f=k.flower({height:.28,color:['#e2574c','#f2c14e','#f7f0e0'][i%3],center:'#7a4a1f'});f.position.set(-.36+i*.09,.26,.05*Math.sin(i*2));g.add(f)}g.position.set(x,0,z);g.rotation.y=r;k.add(g)}
 const wire=[[-6.6,2.9,-.8],[-2.6,3.3,-3.9]],q=new T.CatmullRomCurve3([new T.Vector3(...wire[0]),new T.Vector3(-4.6,2.55,-2.4),new T.Vector3(...wire[1])]);k.add(k.tube(q.getPoints(8).map(p=>p.toArray()),.008,iron));for(let i=1;i<9;i++){const p=q.getPoint(i/9);k.add(k.ball(.045,k.mat('#ffd890','plain',{glow:2.2}),{at:[p.x,p.y-.05,p.z]}))}
}