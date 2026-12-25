function direct(k,s){
 const F=s.actors.Finn,O=s.actors.Oskar,L=k.lantern({size:.34,power:5})
 F.place(1.1,-2.6,160).do(0,'sit',{for:s.start(2)-.2}).feel(0,'sad').look(0,[2,.2,-12])
 O.place(-5.6,.6,70).hold(0,L,{by:'R',raise:.35}).walk(.2,s.start(1)-.1,[[-3,-.8],[-.5,-2]]).feel(0,'neutral')
 F.look(s.start(1)+.1,'Oskar').feel(s.start(1)+.4,'surprised').turn(s.start(2)-.3,'Oskar').feel(s.start(2)-.3,'joy')
 O.turn(s.start(1),'Finn').feel(s.start(1),'happy').do(s.start(1)+.9,'give',{for:s.end(1)-s.start(1)})
 F.do(s.end(2)-.6,'jump',{high:.7})
 s.shot(0,{on:['Finn'],size:'wide',angle:150,move:'push_in'})
 s.shot(s.end(0)-.9,{on:['Oskar'],size:'full',angle:38})
 s.shot(s.start(1)-.1,{on:['Oskar'],size:'medium',angle:24})
 s.shot(s.start(1)+1.8,{on:['Finn','Oskar'],size:'full',angle:20,move:'orbit'})
 s.shot(s.start(2)-.4,{on:['Finn'],size:'close',angle:25,move:'push_in'})
}
