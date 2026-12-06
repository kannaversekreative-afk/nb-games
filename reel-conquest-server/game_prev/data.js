(function(){
'use strict';
const D = window.RWDATA = {};
D.NATIONS = {
world: [
['Canada',-100,58],['Alaska',-152,64],['United States',-98,39],['Mexico',-102,23],['Cuba',-79,21.8],['Greenland',-42,72],
['Colombia',-73,4],['Venezuela',-66,7.5],['Peru',-75,-9.5],['Brazil',-50,-10],['Bolivia',-64.5,-17],['Argentina',-65,-35],['Chile',-71,-40],
['Iceland',-19,65],['United Kingdom',-2,53],['France',2.5,46.5],['Spain',-3.7,40],['Germany',10,51],['Italy',12.5,42.8],['Poland',19.5,52],
['Ukraine',31,49],['Sweden',16,62],['Turkey',35,39],['Russia',40,56],['Siberia',90,62],['Yakutia',125,64],['Kamchatka',160,57],
['Kazakhstan',68,48],['Uzbekistan',64,41.5],['Iran',54,32.5],['Saudi Arabia',45,24],['Egypt',30,26.5],['Libya',17,27],['Algeria',3,28],
['Morocco',-6.5,32],['Mali',-2,17],['Nigeria',8,9.5],['Ghana',-1.2,7.9],['Ethiopia',39.5,8.5],['Sudan',30,15],['DR Congo',23.5,-2.5],
['Kenya',38,0.5],['Angola',17.5,-12],['South Africa',25,-29.5],['Madagascar',46.8,-19.5],['India',78.5,22],['Pakistan',69,29.5],
['Nepal',84,28.2],['China',103,34],['Mongolia',103,46.8],['Japan',138.5,36.5],['Korea',127.8,36.5],['Thailand',101,15.5],
['Indonesia',113.5,-0.8],['Philippines',122,12],['Australia',134,-25],['New Zealand',172,-41.5],['Papua',143,-6],
['West Antarctica',-90,-77],['East Antarctica',80,-74]
],
med: [
['Spain',-4,40],['Portugal',-8,39.5],['France',2.5,46.5],['Italy',12.5,42.5],['Switzerland',8.2,46.8],['Austria',14.5,47.5],['Germany',10,49.5],
['Hungary',19.5,47],['Croatia',16,45.3],['Serbia',20.8,44],['Bosnia',17.8,44.2],['Romania',25,45.8],['Bulgaria',25.3,42.7],['Greece',22,39.5],
['Albania',20,41],['Turkey',33,39],['Cyprus',33,35],['Syria',38.5,35],['Israel',35,31],['Egypt',30,27],['Libya',17,28],['Tunisia',9.5,34],
['Algeria',3,32],['Morocco',-6,32],['Ukraine',32,48.5],['Georgia',43.5,42],['Iraq',40.5,32.5],['Sardinia',9,40],['Sicily',14,37.5],['Crimea',34,45]
]};
D.USERNAMES = ['nihao_young','xXSniperXx','BloxKing_07','pixel_panda','MapGod99','TacoTuesday22','sk8rboi_2011','LunaBelle','NoobSlayer404',
'ItzRoyal','frostbyte_x','GamerGirl_Kay','Captain_Crunch8','zigzag_zoe','Toxic_Tomato','builderbob_44','QuantumQuack','kiwi_kid',
'SirLagsALot','MangoMadness','shadowfox_11','DinoNuggetz','turbo_turtle','Ellie_Plays','VortexVic','bananabread07','CrimsonCat',
'Mr_Pancake','starrynight_23','RocketRaccoon5','salty_sailor','Lil_Conqueror','ProBuilder_X','cheesy_bean','Atlas_Rex','Nova_Sky'];
D.CHAT = ["who's in the party?","anyone wanna ally??","bro stop attacking me","gg","im spamming boats lol","who has the nuke","team up on the big one",
"canada is so op","lag","first time playing this","how do u build ports","pls ally","yo","africa is mine","traitor!!","nice","lets gooo","wait for the timer",
"im just chilling","asia is huge","peace?","help me vs russia","buy cities early","rip","i got a silo"];
D.FRIENDS = ['Ellie_Plays','builderbob_44','kiwi_kid','starrynight_23','Atlas_Rex','MangoMadness'];
// build items: [key,label,base price,kind] kind: place|coast|water|target|instant
D.BUILD = [
[['city','City',125e3,'place'],['port','Port',125e3,'coast'],['factory','Factory',125e3,'place'],['post','Post',50e3,'place'],['sam','SAM',1.5e6,'place'],['silo','Silo',1e6,'place'],['warship','Warship',250e3,'coast'],['fish','Fishing',100e3,'water']],
[['atom','Atom',750e3,'target'],['hbomb','H-Bomb',5e6,'target'],['multi','MIRV',25e6,'target'],['artillery','Artillery',149e3,'place'],['airfield','Airfield',495e3,'place'],['railgun','Railgun',2.5e6,'place'],['mega','Mega',2.5e6,'target'],['scatter','Scatter',5.7e6,'target'],['strike','Strike',0,'target'],['shell','Shell',0,'target'],['reinforce','Reinforce',99e3,'instant']]
];
})();
