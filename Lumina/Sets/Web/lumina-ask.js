// Lumina ask: a phrase → a statement (who · what · how much) → ordinary edits. Pure logic: no UI, no model, no I/O.
// An added element: it reads plain photo records and returns plain ops; nothing in lumina-core or the page changes.
// node lumina-ask.test.mjs
(function(g){

// ---- the word list (data) ------------------------------------------------------------------------
// w[0] is the word the line writes back (phrase, autocomplete); the rest are other ways to say it.
const PICK={
  stop:['everyone','everybody','candidates','candidate','yet','me','the','from','on','of','and','or','with','in','that','are','were','is','ones','those','these','files','please','to','a','quality','level','levels',
    'give','if','its','takes','pics','none','it\'s','whats','what\'s','for','each','you','can','then','so','i','let','lets','let\'s','subject','subjects','up','them','one','but','it','there','at','put','place','gather','pull','bring','line','rows','make','turn',
    'her','him','his','she','he','they','their','we','us','our','my','mine','your','mark','set','got','get','all of','any','some','just show','see','view','display','want','need','would','like','could','should',
    'guess','lemme','let','lets',"let's",'wanna','gonna','gotta','ill',"i'll",'also','anyway','anyways','uh','uhh','um','umm','hmm','er','pls','plz','very','really','kinda','sorta','literally','basically','maybe just',
    'ive',"i've",'already','still','sure','make sure','somewhere','while','dont',"don't",'outlined','outline','overlay','overlaid','dividers','divider','clear dividers'], /* spoken padding (owner-style asks, 2026-12-03): never what the photos show */ /* "make them warmer": make / turn only lead into the look; pronouns and "mark … as a keeper" (2026-12-03) only lead into who */
  not:['not','no','without','except','minus','isn\'t','isnt','aren\'t','arent','never','hide','exclude','skip','toss','ditch','lose','throw out','leave out','pass on',
    'haven\'t','havent','didn\'t','didnt','don\'t','dont','wasn\'t','wasnt','weren\'t','werent','nothing','get rid of','rid of','remove','filter out','take out','cut out','weed out','excluding','other than','apart from','besides','leave off','ignore'],
  scope:[
    {k:'kind',v:'photo',w:['photos','photo','stills','pictures','pics','shots','shot','images','frames']},
    {k:'kind',v:'video',w:['clips','clip','videos','video','footage']},
    {k:'kind',v:'raw',w:['raw','raws']},
    {k:'kind',v:'jpeg',w:['jpeg','jpegs','jpg','jpgs']},
    {k:'kind',v:'phone',w:['phone','iphone']},
    {k:'state',v:'new',w:['new']},
    {k:'state',v:'here',w:['already here','here','duplicates','dupes','imported']},
    {k:'state',v:'unread',w:['unreadable','broken','corrupt']},
    {k:'copy',v:'ok',w:['copied']},
    {k:'copy',v:'bad',w:['uncopied','failed']},
    {k:'part',v:'morning',w:['morning']},
    {k:'part',v:'midday',w:['midday','noon']},
    {k:'part',v:'afternoon',w:['afternoon']},
    {k:'part',v:'evening',w:['evening']},
    {k:'part',v:'night',w:['night']},
    {k:'stars',v:'any',w:['starred','rated','with stars','with a star','have stars','has stars']},   // owner 2026-12-03 "show me the 5 stars", "keepers not starred yet"
    {k:'keep',v:true,w:['kept','keepers','picks','did i keep','have i kept','i kept','i have kept','i\'ve kept','ive kept','did i pick','i picked','my picks','keeper','keeps','selects','my selects','picked','favorites','favourites','the good ones','good ones','winners']},
    {k:'keep',v:false,w:['unkept','unpicked']},
    // decisions as marked (ask-capabilities 2026-12-03): rejected = marked out (R), maybes = marked maybe, undecided = no mark yet
    {k:'dec',v:'out',w:['rejects','rejected','the rejects','my rejects','losers','the bad ones','bad ones','tossed','the ones i rejected','ones i rejected','i rejected','marked out','outs','thrown out','binned']},
    {k:'dec',v:'maybe',w:['maybes','maybe','the maybes','marked maybe','on the fence','not sure','borderline','second choice','second choices']},
    {k:'dec',v:'none',w:['undecided','unmarked','not decided','untouched','not marked','havent decided','haven\'t decided','not yet decided','still to decide','left to decide','unreviewed','not reviewed','unsorted']},
    // a pro's "anything I missed?": the rows not looked at yet (the page's unseen, ⇧U), and the rows that have no keeper yet (prosim 2026-12-03)
    {k:'seen',v:false,w:['anything i missed','what i missed','i missed','missed','what\'s missing','whats missing','missing','unseen','not seen','not seen yet','haven\'t seen','havent seen','not looked at']},
    {k:'rowkept',v:false,w:['rows with nothing kept','rows with no keepers','rows without keepers','rows without a keeper','rows with no picks','rows with nothing picked','rows not kept','empty rows','rows with no keeper']},
    {k:'rowkept',v:true,w:['rows with keepers','rows with a keeper','rows with picks']},
    {k:'where',v:'row',w:['this row','row']},
    {k:'where',v:'stack',w:['this stack','stack']},
    {k:'where',v:'selection',w:['selected','selection']},
    {k:'where',v:'all',w:['everything','all','whole shoot','reset','clear','start over','all photos','show all',
      'where are the rest','where are the others','where did the rest go','where did the others go','where did everything go','where is everything','where did they go','bring back the rest','bring them back','bring everything back','bring back everything','the rest of the photos','rest of the photos','the other photos','all the photos','everything again','all of them']}, /* "where are the rest of the photos?" (owner 2026-12-03): every photo back, never "the rest of what?" */
    {k:'rest',v:true,w:['the rest','rest','everything else','all the rest','the others','others','the other ones']},
    {k:'has',v:'sky',w:['sky','skies']},
    {k:'has',v:'people',w:['people','person','faces']},
    // people by age, relative to the shoot (LuminaAsk.cohort over lumina.ages: each face's age from the Mac's vision model): the canvas rearranges in tiers, sure, maybe, the rest; nothing hides
    {k:'age',v:'older',w:['aunts and uncles','older relatives','aunts','uncles','aunties','auntie','aunt','uncle','elders','older guests','older people','older folks','the older generation','parents','relatives','older ones','the elders']},
    {k:'age',v:'senior',w:['grandparents','grandparent','grandmas','grandpas','grandma','grandpa','grandmother','grandfather','grandmothers','grandfathers','seniors','elderly','the elderly','old people','oldest']},
    {k:'age',v:'child',w:['kids','children','child','kid','little ones','toddlers','babies','baby','the kids','little kids','little children','little kid','small kids','small children','young kids','young children','tiny ones','tiny tots','tots','the little ones']},
    {k:'age',v:'young',w:['younger folks','young people','younger people','young ones','younger ones','young adults','younger guests','the younger generation','youngsters']},
    // who is who (Debug builds: lumina.people): the people the photographer named, found across the shoot's faces; tiers like the ages, nothing hides. A name they gave reads as itself (ctx.people)
    {k:'who',v:'bride-family',w:["the bride's family","bride's family","brides family","the brides family","bride’s family","the bride’s family","the bride's side","bride's side","brides side","bride’s side","the bride's relatives","bride's relatives"]},
    {k:'who',v:'groom-family',w:["the groom's family","groom's family","grooms family","the grooms family","groom’s family","the groom’s family","the groom's side","groom's side","grooms side","groom’s side","the groom's relatives","groom's relatives"]},
    {k:'who',v:'couple',w:['the couple','couple','the bride and groom','bride and groom','the newlyweds','newlyweds','the happy couple']},
    {k:'who',v:'bride',w:['the bride','bride','brides']},
    {k:'who',v:'groom',w:['the groom','groom','grooms']},
    {k:'has',v:'words',w:['read','readable','legible','lettering','writing']},
    {k:'is',v:'sharp',w:['sharp']},
    {k:'focus',v:'on',w:['in focus','focused','focus on','focus on the subject','focus landed','nailed focus','focus nailed']},
    {k:'focus',v:'behind',w:['focus missed','missed focus','focus behind','back focused','backfocused','back focus','misfocused','focus off','out of focus','focus on the background']},
    {k:'hi',v:'blown',w:['blown','blown out','blowouts','blowout','overexposed','over exposed','clipped','burnt out','blown highlights']},
    {k:'hi',v:'fixable',w:['fixable','recoverable','can be fixed','can be saved','savable','saveable','rescuable']},
    {k:'hi',v:'gone',w:['gone','unrecoverable','not fixable','unfixable','lost highlights','beyond saving']},
    {k:'sky',v:'blue',w:['blue sky','blue skies']},
    {k:'sky',v:'grey',w:['grey sky','gray sky','grey skies','gray skies','overcast','dull sky','dull skies']},
    {k:'sky',v:'white',w:['white sky','white skies','washed out sky','blown sky','blown skies']},
    {k:'sky',v:'warm',w:['warm sky','warm skies','golden sky','sunset sky']},
    {k:'expo',v:'lift',w:['needs a lift','need a lift','underexposed','under exposed','liftable','can be lifted','dark but fixable','lift']},
    {k:'expo',v:'clean',w:['clean lift','lifts cleanly','lift cleanly','clean','no grain']},
    {k:'expo',v:'grain',w:['grain','grainy','with grain','noisy if lifted','too dark','too dark to lift','lift with grain']},
    {k:'expo',v:'ok',w:['well exposed','exposure ok','exposed well','exposed right','good exposure']},
    {k:'eyes',v:'shut',w:['eyes shut','eyes closed','closed eyes','blinking','blinks','blink','eys closed','eyes close','eye closed','closed eye','mid blink','mid-blink','someone blinking','blinked']},
    {k:'eyes',v:'open',w:['eyes open','open eyes','all eyes open','everyone with eyes open','everyones eyes open','everyone\'s eyes open','no blinks','no blinking','eyes are open']},
    {k:'cut',v:'off',w:['cut off','cut-off','cropped off','chopped off','runs off the edge','off the edge','clipped by the edge']},
    {k:'is',v:'soft',w:['soft','blurry','blurred','motion blur','motion blurred','motion-blurred','camera shake','out of focus shots']},
    // who: how many people Vision counted (ask-capabilities 2026-12-03); a number with people is read in parse ("3 people", "more than 5 people")
    {k:'ppl',v:[1,1],w:['solo','solos','one person','single person','a single person','alone','by themselves','individual portraits','individuals','solo portraits','single portraits','just one person','1 person']},
    {k:'ppl',v:[2,2],w:['couple','the couple','couples','two people','pair','pairs','duo','both of them','the two of them','2 people','two of them','couple shots','couple portraits']},
    {k:'ppl',v:[4,1e9],w:['group shots','group shot','group photos','group photo','groups','big groups','large groups','big group','large group','group pictures','group pics','big group shots','everyone together','the whole group','crowd shots']},
    // faces: the largest face of size in the frame (the Mac's eyes pass: where it turns, how much it smiles, how big it is)
    {k:'gaze',v:'camera',w:['looking at the camera','looking at camera','looking at me','looking into the camera','looking into camera','looking to camera','facing the camera','facing camera','eye contact','making eye contact','at the camera','to camera','looking at the lens','lookin at camera','lookin at the camera','looking at cam','looking straight','looking straight ahead','camera aware','looking at the viewer','where the person is looking at the camera','person is looking at the camera']},
    {k:'gaze',v:'away',w:['looking away','not looking','not looking at the camera','looking off','looking elsewhere','looking to the side','looking sideways','side profile','profile','profiles','in profile','turned away','candid','candids','candid shots','unposed']},
    {k:'smile',v:'smile',w:['smiling','smiles','smile','smiley','smilie','smilies','smilng','smilin','laughing','laughs','laughter','grinning','grins','happy','happy faces','big smiles','smiling faces','big smile','with a smile','beaming']},
    {k:'smile',v:'nosmile',w:['not smiling','no smile','no smiles','unsmiling','serious','serious faces','straight face','straight faces','frowning','frowns','grumpy','neutral faces','neutral expression']},
    {k:'face',v:'close',w:['close-ups','close ups','closeups','close-up','close up','closeup','tight','tight shots','tight portraits','headshots','headshot','head shots','tight crops','tightly framed','face close-ups','faces up close']},
    // light by the clock and the shoot's own dusk: the hour before the light goes, and the half hour after
    {k:'light',v:'golden',w:['golden hour','golden-hour','goldenhour','golden light','magic hour','sunset light','evening light','late light','warm light at sunset','the golden hour','sunset hour','around sunset','at sunset','before sunset','low sun']},
    {k:'light',v:'blue',w:['blue hour','the blue hour','twilight','gloaming','the gloaming','dusk','at dusk','after sunset','nightfall','after the sun went down','civil twilight']},
    // the camera's own numbers (EXIF): focal length, aperture, shutter, ISO, flash
    {k:'fl',v:[0,28],w:['wide shots','wide shot','wide angle','wide-angle','wides','ultra wide','ultrawide','ultra-wide','wide angle shots','wide lens','wide end','establishing shots','establishing']},
    {k:'fl',v:[100,1e9],w:['telephoto','tele','long lens','zoomed in','long end','telephoto shots','long focal length','compressed']},
    {k:'fnum',v:'open',w:['wide open','shot wide open','max aperture','maximum aperture','fully open','at max aperture','largest aperture']},
    {k:'fnum',v:[0,2.8],w:['shallow depth of field','shallow dof','shallow focus','bokeh','blurry background','blurred background','creamy background']},
    {k:'fnum',v:[5.6,1e9],w:['stopped down','deep depth of field','deep focus','everything in focus','small aperture']},
    {k:'exp',v:[1/30,1e9],w:['slow shutter','slow shutter speed','slow shutter speeds','long exposure','long exposures','dragged shutter','dragging the shutter','drag the shutter','shutter drag','slow shutters']},
    {k:'exp',v:[0,1/1000],w:['fast shutter','fast shutter speed','high shutter speed','frozen motion','freeze frame']},
    {k:'iso',v:[6400,1e9],w:['high iso','high-iso','noisy','noise','very noisy','iso noise','lots of noise','noisy ones','noisy shots']},
    {k:'iso',v:[0,200],w:['low iso','base iso','low-iso','clean iso']},
    {k:'flash',v:true,w:['flash','with flash','flash shots','flash on','flash fired','on camera flash','on-camera flash','used flash','bounce flash','strobe','strobes','speedlight','flashed','with the flash']},
    /* colour (ask-capabilities 2026-12-03, the page's own measure: col.h, the share of the frame in each 30° hue; col.w, red minus blue) */
    {k:'col',v:'red',w:['red','reds','red ones','in red','red photos','with red','lots of red','something red','reddish']},
    {k:'col',v:'orange',w:['orange','oranges','orange ones','orangey','with orange']},
    {k:'col',v:'yellow',w:['yellow','yellows','yellow ones','with yellow','yellowish']},
    {k:'col',v:'green',w:['green','greens','green ones','greenery','with green','lots of green','greenish']},
    {k:'col',v:'blue',w:['blue','blues','blue ones','with blue','lots of blue','bluish','blue photos']},
    {k:'col',v:'purple',w:['purple','purples','violet','lilac','lavender','with purple','purplish']},
    {k:'col',v:'pink',w:['pink','pinks','pink ones','magenta','with pink','pinkish','fuchsia']},
    {k:'col',v:'warm',w:['warm tones','warm toned','warm-toned','warm colours','warm colors','warm palette','warm ones','warm photos','warm shots','warm light','warm looking','warmish','orange tones','amber','tungsten']},
    {k:'col',v:'cool',w:['cool tones','cool toned','cool-toned','cool colours','cool colors','cold tones','cold colours','cold colors','blue tones','blue toned','blue-toned','cool ones','cool light','cold light','cool','cold','blueish','teal tones']},
    {k:'col',v:'vivid',w:['colourful','colorful','vivid colours','vivid colors','lots of colour','lots of color','bright colours','bright colors','saturated ones','very colourful','very colorful','full of colour','full of color']},
    {k:'col',v:'muted',w:['muted colours','muted colors','muted tones','washed out colours','washed out colors','desaturated','monochrome','black and white','b&w','b/w','grey tones','gray tones','colourless','colorless']},
    {k:'flash',v:false,w:['no flash','without flash','natural light','available light','ambient light','ambient','flash off']},
    {k:'is',v:'retake',w:['retakes','retake','near duplicates','near-duplicates','near dupes','almost identical','almost the same','similar frames','repeats','same shot','same shots']},
    {k:'is',v:'dark',w:['dark','low light','lowlight','the dark ones','very dark','really dark']},
    {k:'is',v:'bright',w:['bright','well lit']},
    {k:'is',v:'tall',w:['vertical','verticals','upright','portrait','portraits','in portrait','portrait orientation','tall']},
    {k:'is',v:'wide',w:['horizontal','horizontals','landscape','landscapes','in landscape','landscape orientation','wide']}
  ],
  verb:[
    {k:'show',w:['show','find','only','just','show me','look for','search for','search','where are','where is','give me','bring up','pull up','filter','filter to','filter by','narrow to','isolate','limit to','pull out']},
    {k:'keep',w:['keep','as a keeper','as keepers','as keeper','as a keep','as kept','as a pick','as picks','star','favorite','favourite','accept','approve']},
    {k:'drop',w:['drop','unkeep','un-keep','reject','unpick','un-pick','unmark','un-mark','discard','trash','bin','scrap','as a reject','as rejects','as rejected','not a keeper']},
    {k:'best',w:['best','top','sharpest','strongest','finest','nicest','greatest']},
    {k:'group',w:['by','group by','split by','group','grouped by','organise by','organize by','arrange by','break down by','separate by','bucket by','cluster by']},
    {k:'group',by:'similar',w:['similar','alike','look alike']},
    {k:'look',key:'ev',dir:1,w:['brighter','lighter'],steps:[0.15,0.3,0.6],unit:''},
    {k:'look',key:'ev',dir:-1,w:['darker'],steps:[0.15,0.3,0.6],unit:''},
    {k:'look',key:'temp',dir:1,w:['warmer'],steps:[200,400,800],unit:' K'},
    {k:'look',key:'temp',dir:-1,w:['cooler','colder'],steps:[200,400,800],unit:' K'},
    {k:'look',key:'con',dir:1,w:['punchier','more contrast'],steps:[6,12,24],unit:''},
    {k:'look',key:'con',dir:-1,w:['flatter','less contrast'],steps:[6,12,24],unit:''}
  ],
  says:['says','reads','text'],
  // a word for what is in the photo → the Vision scene labels it may mean; only labels this shoot has count, as "or" chips
  scene:{skyline:['cityscape','skyscraper','skyline'],city:['cityscape','skyscraper','building','street','city'],cityscape:['cityscape','skyscraper'],
    buildings:['building','structure','skyscraper'],building:['building','structure','skyscraper'],architecture:['building','structure','tower','clock tower'],
    signs:['sign','street sign','storefront','signage'],sign:['sign','street sign','storefront','signage'],shops:['storefront','shop','store'],shopfronts:['storefront','shop','store'],shopfront:['storefront','shop','store'],shop:['storefront','shop','store'],
    stores:['storefront','store','shop'],streets:['street','road','alley'],street:['street','road','alley'],towers:['tower'],tower:['tower'], /* exact: "not the tower" drops neither the skyscrapers nor the clock tower (ruled 2026-12-02, trimmed 2026-12-03); a clock tower is asked for by name */
    lights:['light','lamppost','traffic light'],crowds:['crowd','people'],crowd:['crowd','people'],cars:['automobile','car','vehicle'],car:['automobile','car','vehicle'],
    trees:['tree','foliage','plant'],water:['liquid','water','river','sea','lake'],river:['river','water','liquid'],reflections:['water','liquid','lake','river','water body'],reflection:['water','liquid','lake','river','water body'],
    neon:['sign','storefront','light','street sign'],
    motorbike:['motorcycle','scooter','moped'],motorbikes:['motorcycle','scooter','moped'],bikes:['bicycle','motorcycle','scooter'],
    inside:['interior room','interior shop','indoor'],indoors:['interior room','interior shop','indoor'],indoor:['interior room','interior shop','indoor'],
    outside:['outdoor'],outdoors:['outdoor'],lamps:['lamppost','light'],lamp:['lamppost','light'],streetlights:['lamppost','light'],bridges:['bridge'],
    food:['food','dish','meal'],dogs:['dog'],cats:['cat'],flowers:['flower','plant'],mountains:['mountain','hill'],beach:['beach','sand','shore']},
  group:{day:'day',camera:'body',body:'body',lens:'lens',source:'src',card:'src',similar:'similar',subject:'similar',subjects:'similar',nothing:'none',focus:'focus',sharpness:'focus',highlights:'hi',blowouts:'hi',blown:'hi',clipping:'hi'},
  // how the canvas lays out and works the result (the fluid canvas: window.luminaCanvas); any number of these ride along with the verb
  arr:[
    {k:'order',w:['rank by','order by','sort by','ranked by','ordered by','sorted by','rank based on','order based on','sort based on','ranked based on','ordered based on','sorted based on','rank','order','sort']},
    {k:'order',v:'smile',w:['smiling first','smiles first','smile first','smiling ones first','smiles on top','smiling on top']},
    {k:'order',v:'expo',w:['best exposed first','well exposed first','best exposure first','properly exposed first']},
    {k:'order',v:'sharp',w:['sharpest first','most detail first','sharpest on top','best first','sharpest at the top','sharpest to softest','crispest first']},
    {k:'order',v:'time',w:['in order','in time order','time order','oldest first','earliest first','chronological','chronologically','by time','in sequence','as shot','the order i shot them','in the order shot']},
    {k:'order',v:'smile',w:['best smiles first','biggest smiles first','smiliest first','most smiles first','smiles first','smiling first','happiest first','best expressions first','smiles on top','smiling on top']},
    {k:'order',v:'faces',w:['most people first','biggest groups first','largest groups first','most faces first','biggest group first']},
    {k:'order',v:'iso',w:['highest iso first','noisiest first','most noise first']},
    {k:'order',v:'warm',w:['warmest first','warmest on top']},
    {k:'order',v:'bright',w:['brightest first','brightest on top']},
    {k:'order',v:'camera',w:['eye contact first','looking at the camera first','looking at camera first']},
    {k:'order',v:'close',w:['closest first','tightest first','close-ups first','closeups first']},
    {k:'order',v:'newest',w:['newest first','latest first','most recent first','reverse order','backwards','reverse','last first','recent first','newest on top']},
    {k:'mark',v:'focus',w:['in or out','in focus or out','focus map','show focus','where sharp']},
    {k:'mode',v:'pickOne',w:['pick one','pick one per row','one per row','toss the rest']},
    {k:'lock',v:true,w:['lock rows','lock done rows','lock']},
    {k:'lock',v:false,w:['unlock','unlock rows']},
    {k:'tie',v:true,w:['tiebreak','tie break','break ties']},
    {k:'group',v:'similar',w:['no two alike','none alike','all different']},
    {k:'group',v:'none',w:['in a row','in one row','into a row','into one row','in a single row','one row','all in a row']},
    {k:'each',v:true,w:['burst','bursts','each burst','every burst','per burst','per stack','each stack','every stack','from each burst','of each burst','in each burst','each sequence','every sequence','each series','each set','every set','each group','every group','each stack of','sequence','sequences']},
    // a temporary view on the photos found or selected (owner 2026-12-03: "a temp slideshow … so i can cull between a small subset each time"): the canvas is left as it was, esc comes back to it
    {k:'view',v:'strip',w:['slideshow','slide show','slideshow of these','one by one','one at a time','row by row','review','review these','go through these one by one','strip']},
    {k:'view',v:'compare',w:['compare','compare these','side by side','compare side by side','next to each other']},
    {k:'view',v:'grid',w:['in a grid','as a grid','grid','big tiles']},
    // the burst pass (owner 2026-12-03: "composition as a way to get work done faster but also keep the core narrative select like app"): each burst's best three side by side,
    // the proposed pick marked, ⏎ the next burst; "eyes open first" orders each burst's frames by their faces; "with people" keeps the bursts with a face in them
    {k:'bv',v:'go',w:['go through the bursts','go through bursts','go through each burst','go through every burst','through the bursts','burst by burst','one burst at a time','burst pass','review the bursts','review bursts']},
    {k:'bv',v:'cmp',w:['compare this burst','compare the bursts','compare bursts','this burst side by side','the bursts side by side','bursts side by side']},
    {k:'bv',v:'eyes',w:['eyes open first','open eyes first','eyes first','best eyes first','with eyes open first']},
    {k:'bv',v:'people',w:['only bursts with people','bursts with people','only the bursts with people','bursts with people in them','only bursts with faces','bursts with faces','only with people','with people only']},
    /* full screen is the page's own photo view (the canvas's 'photo' move, below); a view's own full screen is space inside it */
    {k:'each',v:'row',w:['first pass','clear the deck','clear deck','proposed picks','proposed','each row','every row','per row','each scene','every scene','per scene','per location','each location','every location','per place','each place','per spot','each spot','per setup','each setup']}
  ],
  // the canvas's own moves, said (Pick only, owner 2026-12-03: "prompting … manipulate the fluid canvas like clicking would"): each is a click, key or pinch the
  // page runs as its own (luminaCanvas.do). stacks: every stack open / folded; stack1: this one; zoom: a step (= / −), reset; breaks: time breaks (sec: the gap, ⌥ − =);
  // goto: a time on the rail; move: to the row above / below / a row of their own (M, a drop); join / split: a stack made / taken apart; select; photo: the large view (Space); back: esc; done: row done (D).
  // "3 per row" and "every 20 minutes" are read from their numbers (parse); "go to 9:30" takes the time after it.
  canvas:[
    {k:'stacks',v:'open',w:['unfurl','unfurl the stacks','unfurl stacks','unfurl all','unfurl them','expand','expand the stacks','expand stacks','expand all','expand them','open all stacks','open all the stacks','open the stacks','open stacks','open their stacks','open every stack','open up the stacks','spread them out','spread out','show every frame','show all frames','every frame','open up the bursts','open the bursts','open all the bursts','expand the bursts','unfurl the bursts','open up all the stacks','open up all stacks','open them up','open up all','open every','open them all','unfold','unfold the stacks','unfold them','fan out','fan them out']},
    {k:'stacks',v:'fold',w:['fold','fold them','fold them up','fold up','fold the stacks','fold stacks','fold all','fold every stack','fold it all','collapse','collapse them','collapse the stacks','collapse all','close the stacks','close all stacks','close stacks','close them','restack','fold them back','fold back','fold it back','fold them back up','fold the stacks back','put them back','fold the bursts','collapse the bursts','fold all the stacks','re-stack','fold them all back','put them back in their stacks','back into stacks']},
    {k:'stack1',v:'open',w:['open this stack','open the stack','open stack','open it up']},
    {k:'stack1',v:'fold',w:['fold this stack','fold the stack','close this stack','close the stack','close stack']},
    {k:'zoom',v:1,w:['bigger','larger','zoom in','closer','bigger tiles','larger tiles','bigger photos','fewer per row','fewer a row']},
    {k:'zoom',v:-1,w:['smaller','zoom out','smaller tiles','smaller photos','more per row','more a row']},
    {k:'zoom',v:'reset',w:['reset zoom','reset the zoom','zoom reset','normal size','default size','home size','usual size']},
    {k:'breaks',v:'scene',w:['by scene','by scenes','rows by scene','scene rows','in scenes']},
    {k:'breaks',v:3600,w:['by the hour','by hour','by hours','hourly','every hour','per hour','hour by hour','rows by the hour','an hour a row','an hour per row']},
    {k:'breaks',v:'auto',w:['breaks follow the zoom','follow the zoom','auto breaks','time breaks auto']},
    {k:'breaks',v:'fine',w:['finer breaks','finer rows','more rows']},
    {k:'breaks',v:'coarse',w:['coarser breaks','coarser rows','fewer rows','longer rows']},
    {k:'goto',w:['go to','jump to','scroll to','take me to','skip to']},
    {k:'move',v:-1,w:['the row above','row above','to the row above','into the row above','up a row','up one row','move up','the row before','row before']},
    {k:'move',v:1,w:['the row below','row below','to the row below','into the row below','down a row','down one row','move down','the row after','row after']},
    {k:'move',v:'new',w:['a row of their own','a row of its own','row of their own','row of its own','their own row','its own row','own row','a new row','new row','into a new row']},
    {k:'join',w:['group these','group them','group those','stack these','stack them','stack those','make a stack','make one stack','into one stack','into a stack','join them','join these']},
    {k:'split',w:['ungroup','ungroup them','unstack','unstack them','split the stack','split them up','split up','break up','break up the stack','break them up','out of the stack','out of their stack','out of its stack']},
    {k:'select',w:['select','select these','select them','select those']},
    {k:'select',v:'row',w:['select this row','select the row','select the whole row','select this whole row','select all of this row','select row']},
    {k:'select',v:'rowNext',w:['and the next row','and the row below','add the next row','add the row below','one more row','the next row too']},
    {k:'select',v:'rowPrev',w:['and the row above','add the row above','the row above too']},
    {k:'photo',w:['open it','open this','open this photo','open the photo','open photo','full screen this one','full screen this','full screen','fullscreen','show it big','large view','big view']},
    {k:'back',w:['back','go back','step back','one back','previous view']},
    {k:'done',w:['row done','done with this row','this row is done','finish this row','finish the row']},
    // the Sort dock's chips, said (a drop on a chip is the same op): saved copies of the photos named, the selection, else the keeps
    {k:'export',v:'instagram',w:['for instagram','to instagram','as instagram','instagram','for insta','insta']},
    {k:'export',v:'jpeg',w:['as jpeg','as jpegs','as jpg','as jpgs','to jpeg','to jpegs','jpeg copies','jpg copies']},
    {k:'export',v:'xmp',w:['as sidecars','sidecars','xmp sidecars','the sidecars','for lightroom','to lightroom','ratings for lightroom']},
    {k:'export',v:'raw',w:['raw copies','a raw copy','raw copy','as raw','as raws','copies of the raws']}
  ],
  canvasNoop:['move','moving','move this','move this photo','move this one','move that one','place','place these','place them','drag','dragging','drag this','drag this photo','drag this one','drag that one','export','save','send','copy','pick the','pick out the'], /* pick the sharpest in each stack: the sharpest (best) keeps */ /* move this …: the cursor's photo, as the keys take it; "this" alone stays unread (keep this ≠ keep everything) */
  // ways of saying how to go through the photos that Pick already does: read, and skipped
  noop:['if none','if there are none','say so','let me know','tell me','if not','how many','which ones','what','which','do i have','have i got',
    'walk me through','walk through','go through','grouped together','grouped','together','anything','something','stuff',
    'can you','could you','would you','please show','i want','i\'d like','id like','i need','for me','right now','real quick','quickly','again','thanks','thank you','are there','is there','do we have','did i take','i took','i shot','did i shoot','in this shoot','from this shoot','in the shoot','on this card','on the card'],
  orderBy:{focus:'sharp',sharpness:'sharp',sharp:'sharp',sharpest:'sharp',detail:'sharp',time:'time',newest:'newest',latest:'newest',oldest:'time',
    // the signals a ranking can follow (owner 2026-12-03 "rank by smiles", "sort by iso", "rank by warmest wb"; ask-line + ask-capabilities): one key per word
    smiles:'smile',smile:'smile',smiling:'smile',smiley:'smile',smiliness:'smile',happiness:'smile',happy:'smile',smilie:'smile',smilies:'smile',smiliest:'smile',expression:'smile',expressions:'smile',happiest:'smile',
    eyes:'eyes',eye:'eyes',blinks:'eyes',exposure:'expo',exposed:'expo',expo:'expo',brightness:'bright',bright:'bright',brightest:'bright',darkness:'dark',
    people:'faces',faces:'faces',persons:'faces',headcount:'faces',crowd:'faces',iso:'iso',noise:'iso',focal:'fl',zoom:'fl',aperture:'fnum',fstop:'fnum','f-stop':'fnum',
    shutter:'exp',warmth:'warm',warm:'warm',warmest:'warm',wb:'warm',temperature:'warm',colour:'warm',color:'warm',gaze:'camera',closeness:'close',size:'close',tightness:'close'},
  months:['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
};

// ---- spans: a part of a clip, in seconds from its start ------------------------------------------------
// Video's "who" can be a part of a clip ("the steady part", "5 s after the bump", "the first 10 s"), not only the clip.
// A span is [in, out) in seconds; a list of spans is sorted and never overlaps. Pure maths: no clip, no page, no model.
// A clip is measured at a few moments (samples: [{t, …}], t in seconds, in order). A sample speaks for the time around it,
// up to halfway to its neighbours and to the clip's ends, so a run of samples that pass is a span.
const SPAN={
  // sorted, clamped to [0, dur], touching or overlapping spans joined, empty ones dropped
  norm(spans,dur){ const L=(spans||[]).map(([a,b])=>[Math.max(0,a),dur==null?b:Math.min(dur,b)]).filter(([a,b])=>b>a).sort((x,y)=>x[0]-y[0]||x[1]-y[1]), out=[];
    for(const s of L){ const p=out[out.length-1]; if(p&&s[0]<=p[1]) p[1]=Math.max(p[1],s[1]); else out.push([s[0],s[1]]); } return out; },
  // the time each sample speaks for: [from, to) per sample
  cells(samples,dur){ return samples.map((s,i)=>[i?(samples[i-1].t+s.t)/2:0,i<samples.length-1?(s.t+samples[i+1].t)/2:dur]); },
  // runs of samples that pass. o.gap: spans closer than this are one (a single bad sample in a good run does not split it when its
  // cell is shorter); o.min: a span shorter than this is dropped; o.pad: seconds taken off each end that touches a failing sample
  // (the edge of a run is where it was measured to fail, so the true edge is somewhere inside the neighbouring cell). A sample for
  // which ok() says null (not measured) never passes.
  runs(samples,ok,dur,o){ o=o||{}; if(!samples||!samples.length||!(dur>0)) return []; const C=SPAN.cells(samples,dur); let out=[];
    samples.forEach((s,i)=>{ if(ok(s,i)===true) out.push(C[i].slice()); }); out=SPAN.norm(out,dur);
    if(o.gap>0){ const J=[]; for(const s of out){ const p=J[J.length-1]; if(p&&s[0]-p[1]<o.gap) p[1]=s[1]; else J.push(s); } out=J; }
    if(o.pad>0) out=out.map(([a,b])=>[a>0?a+o.pad:a,b<dur?b-o.pad:b]).filter(([a,b])=>b>a);
    return o.min>0?out.filter(([a,b])=>b-a>=o.min-1e-9):out; },
  and(A,B){ const out=[]; let i=0,j=0; while(i<A.length&&j<B.length){ const a=Math.max(A[i][0],B[j][0]), b=Math.min(A[i][1],B[j][1]); if(b>a) out.push([a,b]); if(A[i][1]<B[j][1]) i++; else j++; } return out; },
  or(A,B){ return SPAN.norm((A||[]).concat(B||[])); },
  not(A,dur){ const out=[]; let at=0; for(const [a,b] of SPAN.norm(A,dur)){ if(a>at) out.push([at,a]); at=b; } if(dur>at) out.push([at,dur]); return out; },
  head(dur,n){ return dur>0&&n>0?[[0,Math.min(n,dur)]]:[]; },
  tail(dur,n){ return dur>0&&n>0?[[Math.max(0,dur-n),dur]]:[]; },
  mid(dur,n){ return dur>0&&n>0?[[Math.max(0,(dur-n)/2),Math.min(dur,(dur+n)/2)]]:[]; },
  // around a moment: `before` seconds up to it and `after` seconds from it ("5 s after the bump": around(t, 0, 5, dur))
  around(t,before,after,dur){ return SPAN.norm([[t-(before||0),t+(after||0)]],dur); },
  len(A){ return (A||[]).reduce((s,[a,b])=>s+(b-a),0); },
  // moments where a measure stands out: at or over o.floor, at or over o.times × the clip's median, and no lower than the moments either
  // side. Peaks closer than o.gap seconds are one, the highest. Returns their times. ("the bump": a moment the picture moved far more than usual)
  peaks(samples,get,o){ o=o||{}; const V=(samples||[]).map(get), M=V.filter(v=>v!=null).sort((a,b)=>a-b); if(M.length<3) return []; const med=M[Math.floor((M.length-1)/2)], at=Math.max(o.floor||0,(o.times||0)*med), out=[];
    V.forEach((v,i)=>{ if(v==null||v<at||v<=0) return; const a=V[i-1], b=V[i+1]; if((a!=null&&a>v)||(b!=null&&b>v)) return; const p=out[out.length-1]; if(p&&samples[i].t-p.t<(o.gap||0)){ if(v>p.v){ p.t=samples[i].t; p.v=v; } } else out.push({t:samples[i].t,v}); });
    return out.map(p=>p.t); },
  // the longest span, for "the best part": one take out of a clip
  longest(A){ return (A||[]).reduce((m,s)=>!m||s[1]-s[0]>m[1]-m[0]?s:m,null); },
  // on the clip's frames: in rounds down, out rounds up, as whole frame counts {in, out} (the export writes frames, never seconds)
  frames(A,fps,nf){ return (A||[]).map(([a,b])=>({in:Math.max(0,Math.floor(a*fps+1e-6)),out:nf==null?Math.ceil(b*fps-1e-6):Math.min(nf,Math.ceil(b*fps-1e-6))})).filter(x=>x.out>x.in); }
};

// ---- Skim (video): the same line over clips ---------------------------------------------------------
// A surface is its own words (who and what), its own tests for them, and its own plan: ops the Skim page applies as one undo step.
// A clip record: {id, date, mark:'keep'|'maybe'|'cut'|null, dur (s), fps, w, h, tall, gamma ('S-Log3'|'S-Log2'|'HLG'|'none'|null),
// measured (true once the clip's facts are ready, else null), sharp, ev, crush, shake (the Mac's measure, null until measured), pan, motion ('shake'|null), bump (bool), chapter}.
// ops: narrow (ids: the clips the grid shows; every clip = the whole grid again), select (ids: the clips the page selects, for K M C),
// markAs (ids, v: 'keep'|'maybe'|'cut'|null), lookBy (ids, key: a look value of the page's, by: how far), range (v: 'keep'|'cut'|null,
// parts: [{id, spans: [[in, out] s]}]: parts of clips). Every number said back is a measure.
const SKIM_AT={soft:0.35,stop:1,crush:5,short:5,long:60,slow:1.9,still:0.02,shake:1,pan:60,partGap:1,partMin:1,bump:0.03,bumpTimes:4,bumpGap:1,bumpNear:1};
const secs=n=>n<60?n+' s':n%60?Math.floor(n/60)+':'+String(Math.round(n%60)).padStart(2,'0'):n/60+' min';
const durSay=v=>v[0]<0?'under '+secs(v[1]):v[1]>=1e9?'over '+secs(v[0]):secs(v[0])+' to '+secs(v[1]);
const UNIT=/^(s|sec|secs|seconds?|m|min|mins|minutes?)$/;
// a part of a clip: an end of it (first / last / middle n seconds) or where a measure along it passes (the clip's series: [{t, sharp, ev, move}])
const PARTW={sharp:'sharp',soft:'soft',blurry:'soft',blurred:'soft',steady:'steady',still:'steady',stable:'steady',moving:'moving',dark:'dark',bright:'bright'}, PARTN=/^(parts?|bits?|stretch|stretches|sections?|moments?)$/, PARTE={first:'head',opening:'head',last:'tail',closing:'tail',final:'tail',middle:'mid'};
const BUMPW=/^(bumps?|knocks?|jumps?|jolts?)$/, JUMPW=/^(jumps?|jolts?)$/, BUMPS={after:'after',from:'after',since:'after',past:'after',before:'before',until:'before',till:'before',around:'around',near:'around',at:'around'};
const partSay=v=>v.how==='bump'?(v.n!=null?secs(v.n)+' ':'')+v.side+' the '+(v.which?v.which+' ':'')+(v.what||'bump'):v.how==='where'?(v.one?'longest ':'')+v.m+(v.one?' part':' parts'):({head:'first ',tail:'last ',mid:'middle '})[v.how]+secs(v.n);
const partTok=v=>({t:'scope',k:'span',v,say:partSay(v)});
const mmss=s=>{ s=Math.round(s); return Math.floor(s/60)+':'+String(s%60).padStart(2,'0'); };
const SKIM={
  words:{
    stop:PICK.stop.filter(w=>w!=='takes').concat(['clips','clip','videos','video','footage','shots','shot','mark','as','than','long']),
    not:['not','no','without','except','minus','isn\'t','isnt','aren\'t','arent','never'],
    scope:[
      {k:'mark',v:'keep',w:['kept','keeps','keepers','keeper','marked keep']},
      {k:'mark',v:'maybe',w:['maybes','marked maybe']},
      {k:'mark',v:'cut',w:['cuts','cut ones','marked cut']},
      {k:'decided',v:false,w:['undecided','unmarked','not marked','no mark']},
      {k:'decided',v:true,w:['decided','marked']},
      {k:'part',v:'morning',w:['morning']},{k:'part',v:'midday',w:['midday','noon']},{k:'part',v:'afternoon',w:['afternoon']},{k:'part',v:'evening',w:['evening']},{k:'part',v:'night',w:['night']},
      {k:'where',v:'chapter',w:['this chapter','chapter','this scene','scene']},
      {k:'where',v:'selection',w:['selected','selection']},
      {k:'where',v:'all',w:['everything','all','whole shoot','all clips','show all']},
      {k:'rest',v:true,w:['the rest','rest','everything else','all the rest','the others','others','the other ones']},
      {k:'is',v:'sharp',w:['sharp']},
      {k:'is',v:'soft',w:['soft','blurry','blurred','out of focus']},
      {k:'is',v:'dark',w:['dark','underexposed','under exposed']},
      {k:'is',v:'bright',w:['bright','overexposed','over exposed']},
      {k:'is',v:'tall',w:['vertical','verticals','upright','portrait','tall']},
      {k:'is',v:'wide',w:['horizontal','horizontals','landscape','wide']},
      {k:'motion',v:'shake',w:['shaky','shake','shaking','handheld']},
      {k:'motion',v:'pan',w:['pans','pan','panning']},
      {k:'motion',v:'none',w:['steady','still','stable','locked off']},
      // the steady forecast (the page's steadyFore, from the Mac's Steady solve of a shaky clip): fixable = Steady brings it under the line
      {k:'fix',v:'yes',w:['fixable','steady fixes','steady can fix','can be steadied']},
      {k:'fix',v:'no',w:['unfixable','not fixable','stays shaky','too shaky to fix','cant be steadied']},
      {k:'crush',v:true,w:['crushed','crushed blacks','blocked up']},
      {k:'bump',v:true,w:['bump','bumps','bumped','knocked']},
      // the page's own bins (GROUPING.md 2 and 4, SKIM-TAKES.md): what looks accidental (under 2 s, dark or blurred throughout), and takes, clips
      // in a row that show the same view: the best of each group (the sharpest, then the steadiest), the others, or every clip in a group
      {k:'acc',v:true,w:['accidental','probably accidental','accidents','accident','pocket shots','pocket shot','junk','mistakes']},
      {k:'take',v:'best',w:['best take','best takes','the best take','best take of each','best of each take','best take of each group']},
      {k:'take',v:'other',w:['other takes','the other takes','retakes','duplicates','duplicate','dupes','repeats','worse takes']},
      {k:'take',v:'any',w:['takes','take groups','repeated shots','same view','same shot']},
      {k:'dur',v:[-1,SKIM_AT.short],w:['short']},
      {k:'dur',v:[SKIM_AT.long,1e9],w:['long takes','long ones','long clips']},
      {k:'rate',v:'high',w:['slow motion','slowmo','slow-mo','slo-mo','slomo','high frame rate']},
      {k:'rate',v:'other',w:['other rate','odd rate','off rate']},
      {k:'res',v:2160,w:['4k','uhd']},
      {k:'res',v:1080,w:['hd','1080','1080p','full hd']},
      {k:'res',v:720,w:['720','720p']},
      {k:'gamma',v:'S-Log3',w:['s-log3','slog3','s-log 3','log3']},
      {k:'gamma',v:'S-Log2',w:['s-log2','slog2','s-log 2','log2']},
      {k:'gamma',v:'HLG',w:['hlg']},
      {k:'gamma',v:'log',w:['log','s-log','slog']},
      {k:'gamma',v:'none',w:['rec709','rec 709','rec.709','709']},
      {k:'gamma',v:'unknown',w:['no profile','profile unknown','without a profile']}
    ],
    verb:[
      {k:'show',w:['show','find','only','just']},
      {k:'show',v:'select',w:['select','pick out']},
      {k:'mark',v:'keep',w:['keep']},
      {k:'mark',v:'maybe',w:['maybe']},
      {k:'mark',v:'cut',w:['cut','reject','toss','ditch']},
      {k:'mark',v:null,w:['unmark','un-mark','undecide']},
      {k:'best',w:['best','top','sharpest']},
      // the page's own look values (Light and Color): step is what the word moves when no number is said
      {k:'look',key:'ev',dir:1,w:['brighter','lighter'],step:0.3,unit:' stops',name:'exposure'},
      {k:'look',key:'ev',dir:-1,w:['darker'],step:0.3,unit:' stops',name:'exposure'},
      {k:'look',key:'temp',dir:1,w:['warmer'],step:10,unit:'',name:'temp'},
      {k:'look',key:'temp',dir:-1,w:['cooler','colder'],step:10,unit:'',name:'temp'},
      {k:'look',key:'con',dir:1,w:['punchier','more contrast'],step:12,unit:'',name:'contrast'},
      {k:'look',key:'con',dir:-1,w:['flatter','less contrast'],step:12,unit:'',name:'contrast'},
      {k:'look',key:'sat',dir:1,w:['more colour','more color','more saturated'],step:10,unit:'',name:'saturation'},
      {k:'look',key:'sat',dir:-1,w:['less colour','less color','muted','less saturated'],step:10,unit:'',name:'saturation'}
    ],
    says:[], scene:{}, group:{}, arr:[], orderBy:{},
    noop:PICK.noop.filter(w=>w!=='stuff').concat(['row by row','one by one']) /* Pick reads these as a view (one at a time); here they stay ways of saying it */
  },
  restWhy:'the rest of what? say it after a step: soft, then cut the rest',
  starts:['keep','maybe','cut','reject','toss','ditch','unmark','un-mark','undecide','clear','show','select','only','accidental','best take','brighter','lighter','darker','warmer','cooler','colder','punchier','flatter','muted'],
  qk:[],
  test:{
    mark:(it,v)=>(it.mark||null)===v,
    decided:(it,v)=>!!it.mark===v,
    where:(it,v,ctx)=>v==='all'?true:v==='chapter'?!!ctx.cursor&&ctx.cursor.chapter!=null&&it.chapter===ctx.cursor.chapter:!!ctx.selection&&[...ctx.selection].includes(it.id),
    is:(it,v,ctx)=>v==='tall'?it.tall===true:v==='wide'?it.tall===false:v==='dark'?it.ev!=null&&it.ev<=-SKIM_AT.stop:v==='bright'?it.ev!=null&&it.ev>=SKIM_AT.stop:it.sharp==null?false:v==='sharp'?it.sharp>=SKIM_AT.soft:it.sharp<SKIM_AT.soft,
    // shake: the Mac's camera-shake measure (median calm second, % of the frame width a frame; shaky at SKIM_AT.shake, the Mac's own line; null for a clip
    // that whips from end to end), pan: its fastest second (% of the width a second; a number on every clip the Mac measured)
    motion:(it,v)=>it.pan==null?false:v==='pan'?it.pan>=SKIM_AT.pan:v==='none'?it.shake!=null&&!it.motion&&it.pan<SKIM_AT.pan:it.motion===v,
    // fix: 'none' (not shaky), 'steady' (Steady brings it under the line), 'calmer' (less, still shaky), 'no' (it can't help); null until forecast
    fix:(it,v)=>it.fix==null||it.fix==='none'?false:(it.fix==='steady')===(v==='yes'),
    crush:it=>it.crush!=null&&it.crush>=SKIM_AT.crush,
    bump:it=>it.bump===true,
    // accidental: the page's word for the clip ('under 2 s', 'dark', 'blurred', 'dark and blurred'), false once measured and not, null before
    acc:it=>typeof it.accidental==='string',
    // take: the clip's place in its group {k, n, best}, false for a clip on its own
    take:(it,v)=>!!it.take&&(v==='any'||(v==='best'?it.take.best===true:it.take.best===false)),
    dur:(it,v)=>it.dur!=null&&it.dur>v[0]&&it.dur<v[1],
    fps:(it,v)=>it.fps!=null&&Math.abs(it.fps-v)<0.6, // 24 finds 23.976, 60 finds 59.94
    rate:(it,v,ctx)=>it.fps==null||!ctx.rate?false:v==='high'?it.fps>=ctx.rate*SKIM_AT.slow:Math.abs(it.fps-ctx.rate)>0.6,
    res:(it,v)=>{ const s=Math.min(it.w||0,it.h||0); return v===2160?s>=2160:v===1080?s>=1080&&s<2160:s>0&&s<1080; },
    gamma:(it,v)=>v==='log'?/^S-Log/.test(it.gamma||''):v==='unknown'?it.gamma==null:it.gamma===v,
    span:(it,v)=>SKIM.parts(v,it).length>0 // a clip that has such a part
  },
  say:{mark:{keep:'kept',maybe:'maybes',cut:'cuts'},decided:{true:'decided',false:'undecided'},where:{all:'everything',selection:'selected',chapter:'this chapter'},rest:{true:'the rest'},
    is:{sharp:'sharp',soft:'soft',dark:'dark',bright:'bright',tall:'vertical',wide:'horizontal'},motion:{shake:'shaky',pan:'pans',none:'steady'},fix:{yes:'fixable',no:'stays shaky'},crush:{true:'crushed'},bump:{true:'bump'},acc:{true:'accidental'},take:{best:'best take',other:'other takes',any:'takes'},
    rate:{high:'slow motion',other:'other rate'},res:{2160:'4K',1080:'HD',720:'under HD'},gamma:{'S-Log3':'S-Log3','S-Log2':'S-Log2',HLG:'HLG',log:'log',none:'Rec.709',unknown:'no profile'}},
  chip:c=>c.k==='dur'?durSay(c.v):c.k==='fps'?c.v+' fps':c.k==='span'?partSay(c.v):null,
  word:c=>c.k==='dur'?(c.v[0]<0?'under '+c.v[1]+'s':c.v[1]>=1e9?'over '+c.v[0]+'s':null):c.k==='fps'?c.v+'fps':c.k==='span'?(c.v.how==='bump'?(c.v.n!=null?c.v.n+'s ':'')+c.v.side+' the '+(c.v.which?c.v.which+' ':'')+(c.v.what||'bump'):c.v.how==='where'?(c.v.one?'longest ':'')+c.v.m+' part':({head:'first ',tail:'last ',mid:'middle '})[c.v.how]+c.v.n+'s'):null,
  field:c=>c.k==='span'?(c.v.how==='where'?'series':null):c.k==='is'?(c.v==='sharp'||c.v==='soft'?'sharp':c.v==='dark'||c.v==='bright'?'ev':null):c.k==='motion'?'shake':c.k==='fix'?'fix':c.k==='crush'||c.k==='bump'?'measured':c.k==='acc'?'accidental':c.k==='time'||c.k==='part'?'date':null,
  // a length (over 10s, under 2 min, longer than 1:30) or a frame rate (120fps, 60p, 24 fps)
  read(words,i){ const w=words[i];
    const dur=k=>{ const a=words[k]||'', b=words[k+1]||''; let m=/^(\d+(?:\.\d+)?)(s|sec|secs|seconds?|m|min|mins|minutes?)$/.exec(a); if(m) return {n:+m[1]*(/^m/.test(m[2])?60:1),len:1};
      m=/^(\d+):(\d\d)$/.exec(a); if(m) return {n:+m[1]*60+ +m[2],len:1}; return /^\d+(\.\d+)?$/.test(a)&&UNIT.test(b)?{n:+a*(/^m/.test(b)?60:1),len:2}:null; };
    { const one=(w==='longest'||w==='best')&&PARTW[words[i+1]]?1:0, m=PARTW[words[i+one]]; if(m&&PARTN.test(words[i+one+1]||'')) return {tok:partTok({how:'where',m,one:!!one}),len:one+2}; } // the sharp part, the longest steady part
    if(w==='where'||w==='while'){ let k=i+1; while(/^(it|its|it's|it’s|is|the|picture)$/.test(words[k]||'')) k++; if(PARTW[words[k]]) return {tok:partTok({how:'where',m:PARTW[words[k]],one:false}),len:k-i+1}; } // where it is steady
    { let which=null, what='bump'; const bw=k=>{ let j=k; which=null; what='bump'; while(/^(the|a|each|every|any|first|last)$/.test(words[j]||'')){ if(words[j]==='first'||words[j]==='last') which=words[j]; j++; } if(JUMPW.test(words[j]||'')) what='jump'; return BUMPW.test(words[j]||'')?j+1:0; }; // 5s after the bump, before the bump, up to the bump, 2s around the bump
      const d=dur(i), k=d?i+d.len:i, side=BUMPS[words[k]]||(words[k]==='up'&&words[k+1]==='to'?'before':null), e=side?bw(k+(words[k]==='up'?2:1)):0;
      if(e) return {tok:partTok(Object.assign({how:'bump',side,n:d?d.n:null},which?{which}:{},what==='jump'?{what}:{})),len:e-i}; }
    if(PARTE[w]){ const d=dur(i+1); if(d) return {tok:partTok({how:PARTE[w],n:d.n}),len:1+d.len}; } // the first 10 s (the first 10 is ten clips)
    const cmp={longer:1,over:1,above:1,more:1,shorter:-1,under:-1,below:-1,less:-1}[w];
    if(cmp){ const k=words[i+1]==='than'?i+2:i+1, d=dur(k); if(d){ const v=cmp>0?[d.n,1e9]:[-1,d.n]; return {tok:{t:'scope',k:'dur',v,say:durSay(v)},len:k-i+d.len}; } }
    const m=/^(\d+(?:\.\d+)?)(fps|p)$/.exec(w); if(m&&+m[1]<=1000&&!(m[2]==='p'&&+m[1]>=480)) return {tok:{t:'scope',k:'fps',v:+m[1],say:m[1]+'fps'},len:1};
    if(/^\d+(\.\d+)?$/.test(w)&&words[i+1]==='fps') return {tok:{t:'scope',k:'fps',v:+w,say:w+'fps'},len:2};
    return null; },
  // the parts of one clip a part word names, as spans in seconds. Measured words need the clip's series; a moment not measured never passes.
  // two moments in a clip, in seconds, and they are not the same thing. A bump is the frame whose brightness jumps (bumpAt, from the frames
  // the chips read). A jump is a moment the picture changed far more than the clip usually does between two half-second moments (its
  // series): on real clips that is a fast pan, a turn, something crossing the lens, and a knock too, so it is never called a bump.
  bumps(it,what){ const A=SKIM_AT; return what==='jump'?SPAN.peaks(it.series,s=>s.move!=null?s.move:null,{floor:A.bump,times:A.bumpTimes,gap:A.bumpGap}):it.bumpAt!=null?[it.bumpAt]:[]; },
  parts(v,it){ const d=it.dur; if(!(d>0)) return [];
    if(v.how==='bump'){ let T=SKIM.bumps(it,v.what); if(!T.length) return []; if(v.which) T=[v.which==='first'?T[0]:T[T.length-1]]; const n=v.n; // no length said: before the first one, after the last one, a second each side
      return v.side==='around'?SPAN.norm(T.map(t=>n!=null?[t-n/2,t+n/2]:[t-SKIM_AT.bumpNear,t+SKIM_AT.bumpNear]),d):v.side==='after'?(n!=null?SPAN.norm(T.map(t=>[t,t+n]),d):SPAN.norm([[T[T.length-1],d]],d)):(n!=null?SPAN.norm(T.map(t=>[t-n,t]),d):SPAN.norm([[0,T[0]]],d)); }
    if(v.how!=='where') return SPAN[v.how](d,v.n); const L=it.series; if(!L||!L.length) return [];
    const mv=(s,i)=>s.move!=null?s.move:i===0&&L[1]?L[1].move:null, A=SKIM_AT; // the first moment has nothing before it: it moves as the next one does
    const ok={sharp:s=>s.sharp==null?null:s.sharp>=A.soft,soft:s=>s.sharp==null?null:s.sharp<A.soft,dark:s=>s.ev==null?null:s.ev<=-A.stop,bright:s=>s.ev==null?null:s.ev>=A.stop,
      steady:(s,i)=>mv(s,i)==null?null:mv(s,i)<A.still,moving:(s,i)=>mv(s,i)==null?null:mv(s,i)>=A.still}[v.m];
    const R=SPAN.runs(L,ok,d,{gap:A.partGap,min:A.partMin}); if(!v.one) return R; const b=SPAN.longest(R); return b?[b]:[]; },
  // every part word in the statement, together: the first 10 s of the sharp parts is where both hold
  partsOf(st,it){ const C=st.scope.filter(c=>c.k==='span'); if(!C.length) return null; let R=null; for(const c of C){ const P=SKIM.parts(c.v,it); R=R?SPAN.and(R,P):P; } return R.map(([a,b])=>[Math.round(a*100)/100,Math.round(b*100)/100]); },
  plan(st,items,ctx,H){
    if(ctx.view&&!st.scope.length) items=items.filter(it=>ctx.view.has(it.id)); // nobody said who: the clips the step before found, or the ones selected
    const no=(why,done)=>Object.assign({ok:false,why,ops:[],undo:[],n:0,report:''},done?{done:true}:{}), v=st.verb, A=st.arr||{}, ch=!!v&&v.k!=='show';
    if(st.unknown.length&&(!v||ch)) return no('"'+st.unknown[0]+'" is not a word it knows');
    if(st.scope.some(c=>c.k==='rest')&&!ctx.rest) return no(SKIM.restWhy);
    if(ctx.noMotion&&st.scope.some(c=>c.k==='motion')) return no('motion is not measured yet: shaky, pans and steady name no clips');
    const sp=st.scope.some(c=>c.k==='span'); if(sp&&st.scope.some(c=>c.k==='span'&&(c.not||c.or))) return no('say the part itself: the soft parts, the last 5 s');
    if(sp&&v&&(v.k==='best'||(v.k==='mark'&&v.v==='maybe'))) return no(v.k==='best'?'best is for whole clips: say the longest sharp part':'a part is kept or cut: maybe is for a whole clip');
    if(sp&&v&&v.k==='look') return no('a look is for a whole clip');
    if(!v) return no('');
    if('orderBy' in A||(v.k==='best'&&!v.n)) return no('best how many? clips stay in the order they were shot');
    if(ch&&v.k!=='best'&&!st.scope.length&&!ctx.view&&!A.edge) return no('which clips? say who first: soft, shaky, day 2, selected');
    const r=H.resolve(st,items,ctx); if(r.missing.length) return no(({sharp:'sharpness',ev:'exposure',shake:'camera shake',fix:'what Steady can do',measured:'crushed blacks and bumps',accidental:'brightness and sharpness',date:'the time',series:'the picture along the clip'}[r.missing[0]]||r.missing[0])+' has not been measured for these clips yet');
    const who=st.scope.length?st.scope.map(H.chipText).join(', '):ctx.view?'these':'everything', n=r.ids.length, clips=k=>k+' clip'+(k===1?'':'s'), len=L=>{ const s=Math.round(L.reduce((a,it)=>a+(it.dur||0),0)); return Math.floor(s/60)+':'+String(s%60).padStart(2,'0'); };
    { const b=st.scope.find(c=>c.k==='span'&&c.v.how==='bump'&&!c.not); if(!n&&b) return no(b.v.what!=='jump'?'no bump on the frames read in these clips':items.some(it=>it.series&&it.series.length)?'no jump in these clips':'the picture along the clip has not been measured for these clips yet'); }
    if(!n){ const d=st.scope.find(c=>c.k==='day'&&!c.not&&!items.some(it=>H.dayOf(it,ctx)===c.v));
      if(st.scope.some(c=>c.k==='take'&&!c.not)&&!items.some(it=>it.take)) return no('no takes: no two clips in a row show the same view');
      if(st.scope.some(c=>c.k==='acc'&&!c.not)&&!items.some(it=>typeof it.accidental==='string')) return no('no clip looks accidental: none under 2 s, dark or blurred throughout');
      return no(d?(ctx.day0==null?'no clip has a date':d.v<1||d.v>ctx.days?'the shoot has '+ctx.days+' day'+(ctx.days===1?'':'s'):'day '+d.v+' is '+H.dateOf(ctx,d.v)+': no clips that day'):'no clips match'); }
    const sop=v.v==='select'?'select':'narrow';
    if(sp){ const parts=r.set.map(it=>({id:it.id,spans:SKIM.partsOf(st,it)})).filter(p=>p.spans.length), k=parts.reduce((s,p)=>s+p.spans.length,0), ids=parts.map(p=>p.id);
      const say=k+' part'+(k===1?'':'s')+' in '+clips(ids.length)+' · '+mmss(parts.reduce((s,p)=>s+SPAN.len(p.spans),0));
      if(!k) return no('no clips match');
      if(v.k==='show') return {ok:true,why:'',ops:[{op:sop,ids}],undo:[{op:sop,restore:true}],n:ids.length,parts,report:who+' · '+say};
      return {ok:true,why:'',ops:[{op:'range',v:v.v,parts}],undo:[{op:'range',restore:true,ids}],n:k,parts,report:who+' · '+(v.v||'unmark')+' · '+say}; }
    const lookE=v.k==='look'?SKIM.words.verb.find(e=>e.k==='look'&&e.key===v.key&&e.dir===v.dir):null;
    if(lookE){ const by=v.dir*(v.amount!=null?v.amount:lookE.step); return {ok:true,why:'',ops:[{op:'lookBy',ids:r.ids,key:v.key,by}],undo:[{op:'lookBy',ids:r.ids,key:v.key,by:-by}],n,report:who+' · '+lookE.name+' '+(by>0?'+':'−')+Math.abs(by)+lookE.unit+' · '+clips(n)}; }
    if(v.k==='show') return st.scope.length||A.edge?{ok:true,why:'',ops:[{op:sop,ids:r.ids}],undo:[{op:sop,restore:true}],n,report:[st.scope.length?who:'',A.edge?A.edge.end+' '+A.edge.n:''].filter(Boolean).join(', ')+' · '+clips(n)+' · '+len(r.set)}:{ok:true,why:'',ops:[],undo:[],n,report:''};
    const want=v.k==='mark'?v.v:v.k==='best'?'keep':null, L=r.set.filter(it=>(it.mark||null)!==want), ids=L.map(it=>it.id); // drop (clear the rest) takes the mark off
    if(!ids.length) return no(want?'already '+({keep:'kept',maybe:'maybes',cut:'cut'})[want]:'none of these are marked',true);
    const was=new Map(); L.forEach(it=>{ const p=it.mark||null; if(!was.has(p)) was.set(p,[]); was.get(p).push(it.id); });
    return {ok:true,why:'',ops:[{op:'markAs',ids,v:want}],undo:[...was].map(([p,x])=>({op:'markAs',ids:x,v:p})),n:ids.length,
      report:who+' · '+(v.k==='best'?'keep the sharpest '+v.n:want||'unmark')+' · '+clips(ids.length)+' · '+len(L)}; },
  glimpse(st,items,ctx,H){ const out=[], K=k=>st.scope.filter(c=>c.k===k), is=v=>K('is').some(c=>c.v===v);
    K('day').forEach(c=>{ if(ctx.day0!=null) out.push('day '+c.v+' is '+H.dateOf(ctx,c.v)); });
    if(is('soft')||is('sharp')) out.push('soft = sharpness under '+SKIM_AT.soft+', the lowest of the frames read');
    if(is('dark')||is('bright')) out.push('dark, bright = a stop or more from the middle');
    K('motion').forEach(c=>out.push(c.v==='none'?'steady = shake under '+SKIM_AT.shake+' % and no pan over '+SKIM_AT.pan+' % a second':c.v==='shake'?'shaky = the picture jitters '+SKIM_AT.shake+' % of the frame or more a frame once the pan is taken out, in the clip’s median second':'pans = the camera moves '+SKIM_AT.pan+' % of the frame a second or more in some second'));
    K('fix').forEach(c=>out.push(c.v==='yes'?'fixable = shaky, and Steady (Calm) would bring it under '+SKIM_AT.shake+' % of the frame a frame, from the Mac’s solve of its motion':'stays shaky = shaky, and Steady would leave it at '+SKIM_AT.shake+' % or more, or can’t help'));
    if(K('crush').length) out.push('crushed = '+SKIM_AT.crush+' % of the frame or more at black');
    if(K('acc').length) out.push('accidental = under 2 s, dark (3 stops under or half the frame at black) or blurred on every frame read: ⌥C cuts them too');
    K('take').forEach(c=>out.push(c.v==='best'?'best take = the sharpest of clips in a row that show the same view, then the steadiest: ⌥K keeps them too':c.v==='other'?'other takes = the clips in a group that are not its best':'takes = clips in a row that show the same view'));
    K('rate').forEach(c=>out.push(!ctx.rate?'the shoot has no common rate yet':c.v==='high'?'slow motion = '+SKIM_AT.slow+' × the shoot’s '+ctx.rate+' fps or more':'other rate = not the shoot’s '+ctx.rate+' fps'));
    K('gamma').forEach(c=>{ if(c.v==='unknown') out.push('no profile = neither the file nor a sidecar names one'); });
    if(K('span').some(c=>c.v.how==='bump'&&c.v.what!=='jump')) out.push('bump = the brightness jumps on one of the frames read');
    if(K('span').some(c=>c.v.how==='bump'&&c.v.what==='jump')) out.push('jump = the picture changes '+SKIM_AT.bumpTimes+' × what the clip usually does between two moments: a fast pan, a turn, something crossing the lens');
    K('span').forEach(c=>{ const m=c.v.m; if(c.v.how!=='where') return; out.push(m==='steady'||m==='moving'?m+' parts = the picture changed '+(m==='steady'?'under ':'by ')+SKIM_AT.still+(m==='steady'?'':' or more')+' between moments half a second apart':m==='sharp'||m==='soft'?m+' parts = sharpness '+(m==='sharp'?'at or over ':'under ')+SKIM_AT.soft+', measured every half second':m+' parts = a stop or more from the middle, measured every half second'); });
    const v=st.verb; if(v&&v.k==='best') out.push('best = highest sharpness');
    if(v&&v.k==='look'){ const e=SKIM.words.verb.find(x=>x.k==='look'&&x.key===v.key&&x.dir===v.dir); out.push(e.w[0]+' = '+e.name+' '+(v.dir>0?'+':'−')+(v.amount!=null?v.amount:e.step)+e.unit+' on each clip’s look, from where it is · one step: ⌘Z puts each look back'); }
    else if(v&&v.k==='show') out.push(v.v==='select'?'a selection, nothing is marked: K M C mark it':'the grid shows these, nothing is marked: keep, maybe or cut then marks what is shown'); else if(v) out.push(K('span').length?'parts of clips, not the clips: one step, ⌘Z puts them back':'one step: ⌘Z puts every mark back');
    const wait=st.scope.some(c=>SKIM.field(c)==='sharp'||SKIM.field(c)==='ev'||SKIM.field(c)==='measured')?items.filter(it=>!it.measured).length:0; if(wait) out.push(wait+' not measured yet');
    return out.join(' · '); },
  // what may follow a plan just applied, as phrases this table reads (the page offers those that would change or name some clips)
  next(st,items,ctx,can,p){ const O=x=>p&&p.ok&&(p.ops||[]).find(o=>o.op===x), m=O('markAs'), und=items.some(it=>!it.mark);
    if(O('lookBy')&&!m) return [];
    if(m) return (m.v==='keep'?['undecided','cut undecided','kept']:m.v==='cut'?['undecided','keep undecided','cuts']:m.v==='maybe'?['undecided','maybes']:['undecided']).filter(w=>und||!/undecided/.test(w));
    if(O('narrow')) return ['keep','maybe','cut'];
    if(O('select')) return ['keep selected','maybe selected','cut selected'];
    return und?['undecided']:[]; },
  // ---- read loosely (2026-12-06, owner: Skim's line "as loose of queries" as Pick's, and no completions) -------------------------
  // loose(text, items, ctx, env, H): any phrase, however it is said, is answered with something Skim can do. It never asks back and
  // never names a word it could not read. What it answers:
  //   {kind:'marks', ch, plan}                  marks, looks, parts or a selection: the strict reading's plan, one undo step on the page
  //   {kind:'view', bands, how, n, said, note}  a temporary view of the grid: bands [{name, ids, quiet}] top to bottom (the page puts every
  //                                             other clip under them as "the rest": nothing is hidden). how: 'split' | 'mark' as the words
  //                                             said it, 'rank' | 'group' for an order or sections, null for the page's own rule
  //   {kind:'find', words, said}                words it has no measure for: the page asks the Mac's moment search and shows what that finds
  //   {kind:'back'} {kind:'home'} {kind:'flip'} the view taken away, every view taken away, the view turned round
  //   {kind:'none', note}                       nothing changes, said in a few words (none found, a measure that is not there yet)
  // env: {view: Set of the clips the view up found (null: no view), cur: the clip under the cursor}. said: how it was read, in the line's
  // own words. A mark is only ever made when every word that could name clips was read: "cut the dog clips" finds, it never cuts.
  // why it was read that way, where his word did not mean its usual line: said under his words after ⏎ (the page's reasoning line). Never a hint of what to type.
  why(text,items,ctx,R){ const t=String(text||'').toLowerCase(), A=SKIM_AT, L=SKIM.lenFit(items), w=[], has=s=>JSON.stringify([R&&R.said,R&&R.bands&&R.bands.map(b=>b.name),R&&R.plan&&R.plan.report]).indexOf(s)>=0;
    if(/\blong\b/.test(t)&&L.long!==A.long&&has('over '+L.long)) w.push('no clip here reaches '+(A.long>=60?(A.long/60)+' min':A.long+' s')+', so long is the longest third');
    if(/\bshort\b/.test(t)&&L.short!==A.short&&has('under '+L.short)) w.push('no clip here is under '+A.short+' s, so short is the shortest third');
    if(/\b(?:selected|selection)\b/.test(t)&&!(ctx&&ctx.selection&&ctx.selection.size)&&R&&R.kind==='view') w.push('nothing is selected in the grid, so selected is the Selected mark');
    if(/\bsubject'?s? (?:sh\w{5,8}|focus)\b|\bsharpness of (?:the |my )?subject|\bhow sharp (?:the |my )?subject/.test(t)&&R&&R.kind==='view') w.push('sharpness is the whole frame’s: the subject alone is not measured');
    return w.join(' · '); },
  // what the Mac's own model is told (Debug builds, the loopback; nothing leaves the Mac): the reader's words that read on this shoot, the shoot's
  // facts, and how to answer. Its answer is steps in those words; the page reads every step again and runs only the ones that read.
  brief(items,ctx,read){ const L=SKIM.lenFit(items), n=items.length, D=items.map(it=>it.dur).filter(d=>d>0).sort((a,b)=>a-b), mk=k=>items.filter(it=>(it.mark||null)===k).length, days=(ctx&&ctx.days)||1;
    // only what this shoot can answer is offered: a phrase the reader reads as a view with clips in it (so "best take" is not
    // there on a shoot with no takes, and the model can't lean on it for "best")
    const ok=p=>{ try{ const R=read(p); return !!R&&R.kind==='view'&&R.bands.some(b=>b.ids.length); }catch(_){ return false; } }, keep=a=>a.filter(ok);
    const who=keep((days>1?((ctx&&ctx.dayHas)||[]).slice(0,4).map(d=>'day '+d):[]).concat(['undecided','kept','maybe','cut','long takes','short','shaky','steady','soft','sharp','dark','bright','crushed','slow motion','vertical','best take','accidental','usable','the bad ones']));
    const ord=keep(['longest first','shortest first','newest first','oldest first','sharpest first','softest first','steadiest first','shakiest first','brightest first','darkest first','by day','by length']);
    const sec=x=>Math.max(1,Math.round(x))+' s', has=w=>who.indexOf(w)>=0, flaws=['accidental','soft','shaky'].filter(has), rough=flaws.join(' or ')||(has('the bad ones')?'the bad ones':''), d2=days>1&&has('day 2')?'day 2':'';
    const kinds=who.filter(w=>!/^day |^(?:undecided|kept|maybe|cut)$/.test(w)), either=flaws.length>1?flaws[0]+' or '+flaws[1]:kinds.length>1?kinds[0]+' or '+kinds[1]:'';   // the joins it is shown use only words offered here
    const ex=[];
    if(ord.indexOf('longest first')>=0) ex.push('"line them up by how long they run" -> {"steps":["longest first"],"cant":[]}');
    if(has('shaky')) ex.push('"lose the wobbly stuff" -> {"steps":["shaky","cut those"],"cant":[]}');
    if(flaws.length>1) ex.push('"bin anything '+(flaws[1]==='soft'?'blurry':'wobbly')+' or '+(flaws[0]==='accidental'?'shot by accident':'blurry')+'" -> {"steps":["'+flaws[0]+' or '+flaws[1]+'","cut those"],"cant":[]}');
    if(rough) ex.push('"give me a hand with these" -> {"steps":["undecided '+rough+'"],"cant":[]}');
    if(rough&&d2) ex.push('"have a go at '+d2+' for me" -> {"steps":["'+d2+' '+rough+'"],"cant":[]}');
    if(has('usable')) ex.push('"what is my best material" -> {"steps":["usable sharpest first"],"cant":[]}');
    if(has('the bad ones')) ex.push('"which of these would you never use" -> {"steps":["the bad ones"],"cant":[]}');
    ex.push('"find the clips with the dog" -> {"steps":[],"cant":["the dog"]}','"something calm to end on" -> {"steps":[],"cant":["calm","end on"]}','"make it look like a wes anderson film" -> {"steps":[],"cant":["look like a wes anderson film"]}');
    return ['You help a film editor sort video clips. Turn the editor\'s sentence into at most 6 short steps an app can read. One step is often enough.',
      'Answer with JSON only: {"steps":["..."],"cant":["..."]}.',
      'Rules:',
      '- A step is one short phrase made only of the words listed below. Use no other words.',
      '- Steps run in order. "those" means the clips the step before it showed.',
      '- To change clips: one step that names them, then one step that acts on "those". Two kinds of clip go in one step, joined with "or".',
      '- Change clips only when the sentence tells you to (cut, bin, lose, ditch, keep, save). A question, or a sentence that only asks to see or find, shows clips and changes nothing.',
      '- "keep those" only when the sentence says keep or save.',
      (rough?'- A sentence that asks for help but names no clips (tidy up, a first pass, where to start): show the rough clips he has not decided on, "undecided '+rough+'", and change nothing.':'- A sentence that asks for help but names no clips: show "undecided" and change nothing.'),
      '- You cannot see what is in a clip. A thing, a person, a place, a mood or a part of the film (a dog, people, the sunset, b-roll, the intro) goes in "cant" in the editor\'s own words, with no steps. Never guess a word for it.',
      'Words that name clips: '+who.join(' · ')+'.'+(kinds.length?' They can be joined: "'+(d2||'undecided')+' '+(has('shaky')?'shaky':kinds[0])+'"'+(either?', "'+either+'"':'')+'.':''),
      'Orders and groups, alone or after words that name clips: '+ord.join(' · ')+'.',
      'Actions on the clips just shown: keep those · maybe those · cut those · unmark those · those warmer · those cooler · those brighter · those darker.',
      'This shoot: '+n+' clips over '+days+' day'+(days===1?'':'s')+(D.length?', from '+sec(D[0])+' to '+sec(D[D.length-1]):'')+'. Here "long takes" is over '+L.long+' s and "short" is under '+L.short+' s. Marked now: '+mk('keep')+' kept, '+mk('maybe')+' maybe, '+mk('cut')+' cut.',
      '- Four other whole steps, only when the sentence asks for exactly that: "rec709 on" (normal colour instead of the flat log picture; "rec709 off" for log), "propose windows" (a dotted in and out on every clip), "wait for me" (the editor looks before the next step), "folders by selected then days" or "folders by day". Never choose a look (warmer, cooler, brighter) the sentence does not name.',
      'Examples:'].concat(ex).join('\n'); },
  // A STEP THAT IS NOT ABOUT WHICH CLIPS (2026-12-07): the Rec.709 view, a window proposed on every clip (drawn dotted, his to take),
  // the folders (selected, then the rest by day: a draft, nothing moves until Apply), and a pause that is his ("then I'll go").
  //   {kind:'pv', on}  {kind:'propose', why}  {kind:'folders', sel, days}  {kind:'wait'}      null: not one of these
  move(raw,items){ const t=' '+String(raw||'').toLowerCase().replace(/[’‘]/g,"'").replace(/[?!.,;:]+/g,' ').replace(/\s+/g,' ').trim()+' ';
    if(/^ (?:and |then |ok |okay |so )*(?:i'?ll|i will|let me|i'?d like to|i want to|i) (?:go(?: through (?:them|it|these|those|each))?|take (?:a |my )?(?:look|pass|turn)|look|check(?: them| it)?|have a look|review(?: them| it)?|take over|take it from (?:here|there)) $|^ (?:and |then )*(?:wait|pause|hold on|hang on|stop there|stop here)(?: for me| here| there)?(?: (?:while|so|until|till) i (?:can )?(?:check|look|have a look|take a look|go through (?:them|it)|review(?: them)?|am done|'m done))? $|^ (?:and |then )*(?:my turn|over to me) $/.test(t)) return {kind:'wait',said:'yours'};
    const pv=/^ (?:(?:turn|switch|put|set|flip|show|view|preview|see|watch|go|use)\s+)?(?:(on|off)\s+)?(?:(?:it|them|everything|this|these|all|the clips|all clips|the footage)\s+)?(?:(?:in|to|on|into|with|as)\s+)?(?:the\s+)?rec ?\.? ?709(?:\s+(?:view|preview|look|colou?r|mode))?(?:\s+(on|off))?(?:\s+(?:please|pls))? $/.exec(t);
    if(pv){ const said=/^ (?:turn|switch|put|set|flip|show|view|preview|see|watch|go|use)\b/.test(t)||/\b(?:in|to|into|as) (?:the )?rec/.test(t)||!!(pv[1]||pv[2])||/\b(?:view|preview|mode)\b/.test(t), off=(pv[1]||pv[2])==='off';
      if(said||!(items||[]).some(it=>it.gamma==='none')) return {kind:'pv',on:!off,said:'Rec.709 '+(off?'off':'on')}; }   // the bare word stays "the Rec.709 clips" on a shoot that has some
    if(/^ (?:(?:turn|switch|put|show|give me|use|go to|back to) (?:on |me )?)?(?:the )?(?:normal|proper|real|true|natural) colou?rs?(?: on| back| view| please| pls)* $|^ (?:take|turn|switch|get) (?:the )?(?:log|flat)(?: look| view| picture)? (?:off|away) $/.test(t)) return {kind:'pv',on:true,said:'Rec.709 on'};
    if(/^ (?:(?:turn|switch) (?:on )?)?(?:the )?(?:log|flat) (?:view|look|picture)(?: on)? $|^ (?:show|view|see) (?:it |them )?(?:in |as )?(?:log|flat) $/.test(t)) return {kind:'pv',on:false,said:'Rec.709 off'};
    const WIN=/\b(?:windows?|in and out|ins and outs|in\/out|in-out|trim points?|(?:usable|clean|good|best|steady|stable|sharp|nice|clear) (?:parts?|bits?|stretch(?:es)?|sections?|portions?))\b/;
    if(WIN.test(t)&&/\b(?:draw|propose|suggest|sketch|mark out|outline|dotted|dashed|pencil|rough in|find me|give me|show me)\b/.test(t)&&!/\b(?:keep|cut)\b/.test(t)){
      const blind=/\b(?:obstruct\w*|disturb\w*|distrub\w*|peripher\w*|photo ?bomb\w*|in the way|block\w*|walk\w* (?:past|through|in)|edges? of (?:the )?frame|people|person|someone|cars?)\b/.test(t);
      return {kind:'propose',said:'windows, dotted',why:blind?'no measure for what crosses the frame or blocks it, so the window is the steady, sharp stretch':''}; }
    if((/\b(?:folders?|folder system|directories)\b/.test(t)||/^ (?:then |and )*(?:file|tidy|organi[sz]e) (?:them|these|those|it|everything|the clips|all (?:the )?clips)(?: (?:all|up|away))?\b/.test(t))&&(/^ (?:then |and )*(?:file|tidy|organi[sz]e)\b/.test(t)||/\b(?:save|export|sort\w*|move|put|file|organi[sz]e|arrange|tidy|split|make|into)\b/.test(t)||/^ (?:a )?folders? (?:by|for|per|of)\b/.test(t))){
      const sel=/\b(?:keeps?|kept|keepers?|selects?|selected|picks?|picked|chosen|favou?rites?)\b/.test(t), days=/\b(?:day by day|by day|per day|each day|daily|days?|dates?)\b/.test(t), S=sel||!days, D=days||!sel;
      return {kind:'folders',sel:S,days:D,said:'folders: '+(S&&D?'selected, then the rest by day':S?'selected':'by day')}; }
    return null; },
  // ONE SENTENCE, SEVERAL STEPS: where a sentence ends, "then", "afterward", and an "and" before a word that starts something. "…then the
  // rest" stays in its step. Each step is read on its own; a step that can't be read stops nothing.
  steps(raw){ const HOLD='\u0001', THEN='(?:then|hten|tehn|thne)';
    let t=String(raw||'').replace(/[’‘]/g,"'").replace(new RegExp('\\b((?:and\\s+)?)'+THEN+'(\\s+(?:the\\s+)?(?:rest|others?|remainder|remaining|everything else)\\b)','gi'),(m,a,c)=>a+HOLD+c);
    const DO='(?:order|sort|rank|group|arrange|line|show|draw|propose|suggest|sketch|pencil|save|export|keep|cut|bin|trash|delete|ditch|lose|drop|remove|chuck|make|put|turn|switch|set|give|add|warm|cool|brighten|darken|find|select|mark|file|tidy|move|organi[sz]e|i\'?ll|ill|let me|wait|pause|hold on|hang on)';
    const cut=new RegExp('(?:[.;!?]+(?=\\s|$)|\\n+|,?\\s*\\b(?:and\\s+)?(?:'+THEN+'|after ?wards?|after that|next up|finally|lastly|once (?:that\'?s|that is) done)\\b,?|,?\\s+and\\s+(?='+DO+'\\b)|,\\s+(?='+DO+'\\b))','i');
    const out=[]; let rest=t, m;
    while((m=cut.exec(rest))){ out.push(rest.slice(0,m.index)); rest=rest.slice(m.index+m[0].length); } out.push(rest);
    return out.map(x=>x.replace(new RegExp(HOLD,'g'),'then').replace(/^\s*(?:and|also|please|pls|ok|okay|so)\s+/i,'').replace(/\s+/g,' ').trim()).filter(Boolean); },
  loose(text,items,ctx,env,H){ env=env||{}; const L=SKIM_LOOSE, N=items.length, raw=String(text||'');
    { const mv=SKIM.move(raw,items); if(mv) return mv; }
    let t=' '+raw.toLowerCase().replace(/[’‘]/g,"'").replace(/[?!]+/g,' ').replace(/\.(?=\s|$)/g,' ')+' ';
    const CNT=/\bhow (?:many|much)\b|\bhow long (?:is|are|was|were)\b|\btotal (?:length|time|duration)(?: of)?\b|\bcount\b/g, count=CNT.test(t); t=t.replace(CNT,' '); // a question about how many or how long: the same find, the note leads with the count
    // a day said in words is the day's number ("the second day", "day two"): before the phrase table, where "first" and "one" mean other things
    { const DN={one:1,two:2,three:3,four:4,five:5,six:6,seven:7}, DO={first:1,second:2,third:3,fourth:4,fifth:5,sixth:6,seventh:7,'1st':1,'2nd':2,'3rd':3,'4th':4,'5th':5};
      t=t.replace(/\bday (one|two|three|four|five|six|seven)\b/g,(m,w)=>'day '+DN[w]).replace(/\b(?:the |our |my )?(first|second|third|fourth|fifth|sixth|seventh|1st|2nd|3rd|4th|5th) day\b/g,(m,w)=>'day '+DO[w]); }
    for(const [re,to] of L.syn) t=t.replace(re,to);
    // "long" and "short" fit the shoot (lenFit): where no clip reaches the fixed line, the longest or shortest third, said by its own cut
    const LEN=SKIM.lenFit(items); if(LEN.long!==SKIM_AT.long) t=t.replace(/\blong takes\b/g,' over '+LEN.long+'s '); if(LEN.short!==SKIM_AT.short) t=t.replace(/\bshort\b/g,' under '+LEN.short+'s ');
    // "selected" is the selection while clips are selected; with none it is the Selected mark, as the dock calls it, for a
    // look at them only: no mark and no look is made on that reading ("cut the selected ones" with none selected changes nothing)
    if(!(ctx.selection&&ctx.selection.size)&&!env.selSaid&&/\b(?:selected|selection)\b/.test(t)){ const R=SKIM.loose(raw.replace(/\b(?:selected|selection)\b/gi,'kept'),items,ctx,Object.assign({},env,{selSaid:true}),H); if(R&&R.kind!=='marks') return R; }
    t=t.replace(/\s+/g,' ').trim();
    const none=note=>({kind:'none',note,n:0}), clipsN=k=>k+' clip'+(k===1?'':'s'), len=S=>mmss(S.reduce((a,it)=>a+(it.dur||0),0)), byId=new Map(items.map(it=>[it.id,it]));
    if(!t) return none('');
    if(/^(?:go )?back$|^undo that$|^never ?mind$|^previous$|^before that$/.test(t)) return {kind:'back'};
    if(/^(?:show )?(?:all|everything|every clip|all clips|all of them|the whole shoot|the lot)(?: again)?$|^(?:reset|clear|home|start over|as it was|normal|back to normal|clear (?:that|it|the view))$/.test(t)) return {kind:'home'};
    if(/^(?:flip|reverse|invert)(?: (?:it|that|them|the order))?$|^(?:the )?other way(?: (?:round|around))?$/.test(t)) return {kind:'flip'};
    // where it looks: the whole shoot, unless the words point at what the view up found ("only the sharp ones", "cut those")
    const follow=!!env.view&&env.view.size>0&&(/^(?:only|just|and|also|plus|but|not|without|except|minus|now)\b|\b(?:these|those|them|of them|in here|among them|they)\b/.test(t));
    const restSaid=!!env.view&&env.view.size>0&&/\b(?:rest|everything else|others?|other ones)\b/.test(t); // the rest of what the view up found
    const pool=follow?items.filter(it=>env.view.has(it.id)):items, cx=Object.assign({},ctx,{view:restSaid?env.view:null,rest:null});
    // how the answer is laid out, when the words say it
    let how=/\b(?:on top|at the top|to the top|up top|separately|on their own|apart|pull(?:ed)? out|float)\b/.test(t)?'split':/\b(?:highlight|outline|point out|circle|where (?:are|is)|where's|in place)\b/.test(t)?'mark':null;
    t=t.replace(/\b(?:on top|at the top|to the top|up top|separately|on their own|in place|pull(?:ed)? out)\b/g,' ');
    // an order (a superlative, "by length", "longest first") and a count with it ("the 3 longest", "the longest one")
    let ord=null, topN=null; const SUP=L.supRe, num=w=>/^\d+$/.test(w)?+w:L.num[w]||null, setOrd=(w,n)=>{ ord=L.sup[w].slice(); if(n) topN=n; };
    t=t.replace(new RegExp('\\b('+SUP+')\\s+to\\s+(?:'+SUP+')\\b'),(m,a)=>{ setOrd(a); return ' '; });
    if(!ord) t=t.replace(new RegExp('(\\bday\\s+)?\\b(?:top |first |best )?(\\d+|'+L.numRe+')\\s+('+SUP+')\\b'),(m,d,n,a)=>{ if(d) return m; setOrd(a,num(n)); return ' '; }); // "day 2 longest first": the 2 is the day's, never a count
    if(!ord) t=t.replace(new RegExp('\\b('+SUP+')\\s+(\\d+|'+L.numRe+')\\b(?!\\s*(?:s|sec|secs|seconds?|m|min|mins|minutes?|fps|p)\\b)'),(m,a,n)=>{ setOrd(a,num(n)); return ' '; });
    if(!ord) t=t.replace(new RegExp('\\b('+SUP+')(?:\\s+(?:ones?|clips?|shots?|videos?))?\\s+(?:first|leading|to start)\\b'),(m,a)=>{ setOrd(a); return ' '; });
    if(!ord) t=t.replace(new RegExp('\\b('+SUP+')\\s+(?:one|clip|shot|video)\\b'),(m,a)=>{ setOrd(a,1); return ' '; });
    // "the long ones first", "the shaky ones first then the rest": on top, as "first" is at the end of a line. "the first", "the first 3", "first clip" stay the shoot's first clips
    if(!how&&!ord&&/\S (?:first|leading)(?: (?:and )?then (?:the )?(?:rest|others?|everything else))?(?: (?:please|pls))?$/.test(t)&&!/\b(?:the|very|my|our) first\b/.test(t)){ how='split'; t=t.replace(/ (?:first|leading)(?: (?:and )?then (?:the )?(?:rest|others?|everything else))?(?= (?:please|pls)$|$)/,' '); }
    if(!ord&&!/\b(?:keep|maybe|cut|unmark|select)\b/.test(t)) t=t.replace(new RegExp('\\b(?:top|best)\\s+(\\d+|'+L.numRe+')\\b|\\b(\\d+|'+L.numRe+')\\s+best\\b'),(m,a,b)=>{ setOrd('sharpest',num(a||b)); return ' '; }); // "top 5" with no keep said is a look at them, never a mark
    const GV=/\b(?:group|split|separate|bucket|divide|section|categori[sz]e|cluster|pile|break|chunk)\w*\b/.test(t), OV=/\b(?:sort|rank|order|arrange|line|list|stack)\w*\b/.test(t);
    let grp=null; // sections by something the clips carry ("by day", "group by focus", "day by day")
    t=t.replace(/\b(?:(\w+) by \1|(?:by|per|into|for each|for every)\s+(?:the\s+|their\s+|its\s+|each\s+|every\s+)?(\w+))\b(?:\s+(descending|ascending|reversed?|backwards|high to low|low to high))?/g,(m,dd,nn,dir)=>{ let w=dd||nn; if(!L.grp[w]&&!L.grp[w.replace(/s$/,'')]&&!L.by[w]){ const fx=SKIM.looseSpell(w,[...Object.keys(L.by),...Object.keys(L.grp)],true); if(fx){ (env.spelt=env.spelt||[]).push([w,fx]); w=fx; } } const g=L.grp[w]||L.grp[w.replace(/s$/,'')], o=L.by[w];
      if(ord||grp||(!g&&!o)) return m; if(o&&(OV||!g)&&!GV){ ord=o.slice(); if(dir&&/desc|high to low/.test(dir)) ord[1]='desc'; else if(dir&&/asc|low to high/.test(dir)) ord[1]='asc'; else if(dir) ord[1]=ord[1]==='asc'?'desc':'asc'; } else if(g) grp=g; else ord=o.slice(); return ' '; });
    if(!ord&&!grp) t=t.replace(new RegExp('\\b('+SUP+')\\b'),(m,a)=>{ if(/\b(?:keep|maybe|cut|unmark|select)\b/.test(t)&&L.sup[a][0]==='sharp'&&L.sup[a][1]==='desc') return m; setOrd(a); return ' '; }); // "keep the sharpest": the strict reading's own best
    if(ord&&ord[0]==='date'&&ord[1]==='asc'&&!topN&&!grp&&!t.replace(/\b(?:sort|rank|order|arrange|line|list|them|it|these|those|the|clips?|in|up|by)\b/g,'').trim()) return {kind:'home',note:'in time order'};
    if(ord||grp) t=t.replace(/\b(?:group|split|separate|bucket|divide|section|categori[sz]e|cluster|pile|break|chunk|sort|rank|order|arrange|line|list|stack)(?:ed|s|ing)?\b(?: (?:them|it|these|those|up|down|out))*/g,' ');
    // a list read as sections: "sharp vs soft", "kept, maybes and cuts in three piles", "separate the vertical from the horizontal"
    let secs=null; if(!grp){ const vs=/\b(?:vs\.?|versus|against|compared (?:to|with))(?=\s)/.test(t), piles=/\b(?:in|into)\s+(?:\w+\s+)?(?:sections|bands|piles|buckets|groups|rows|stacks)\b|\bside by side\b/.test(t)||(GV&&/,|\band\b|\bfrom\b/.test(t));
      if(vs||piles){ const body=t.replace(/\b(?:in|into)\s+(?:\w+\s+)?(?:sections|bands|piles|buckets|groups|rows|stacks)\b|\bside by side\b/g,' ').replace(/\b(?:group|split|separate|bucket|divide|section|categori[sz]e|cluster|pile|break|chunk)(?:ed|s|ing)?\b(?: (?:them|it|these|those|up|down|out))*/g,' ');
        const parts=body.split(vs?/\s*(?:\bvs\.?|\bversus\b|\bagainst\b|\bcompared (?:to|with)\b|,)\s*/:/\s*,\s*(?:and\s+)?|\s+and\s+|\s+from\s+|\s+then\s+/).map(s=>s.replace(/\s+/g,' ').trim()).filter(Boolean);
        if(parts.length>=2){ const B=[]; for(const q of parts){ const q2=q.replace(/^(?:the |all |my |and )+/,'').replace(/^(cut|keep|maybe)$/,(m,w)=>({cut:'cuts',keep:'kept',maybe:'maybes'})[w]); if(/^(?:the )?(?:rest|others?|everything else)$/.test(q2)) continue;
            const r=this.looseRun(q2,pool,cx,H), sc=r.c.st?r.c.st.scope:[]; if(!sc.length||r.unread.length) continue; const R=H.resolve(Object.assign({},r.c.st,{verb:{k:'show'},arr:{}}),pool,cx); B.push({name:q2.replace(/\b(?:ones?|clips?|shots?|videos?|footage|stuff)\b/g,'').replace(/\s+/g,' ').trim().slice(0,40)||sc.map(H.chipText).join(', '),ids:R.ids}); }
          if(B.length>=2||(B.length===1&&vs)) secs=B; } } }
    if(secs){ const has=secs.filter(b=>b.ids.length); if(!has.length) return none('none of those here');
      return {kind:'view',bands:has,how:'group',n:has.reduce((a,b)=>a+b.ids.length,0),said:secs.map(b=>b.name).join(' · '),note:secs.map(b=>b.name+' '+b.ids.length).join(' · ')}; }
    // the rest of the words: who, and what to do with them
    const r=this.looseRun(t,pool,cx,H), c=r.c, st=c.st||{scope:[],verb:null,unknown:[]}, v=st.verb, multi=c.parts.length>1, changes=!!v&&v.k!=='show';
    const said0=st.scope.map(H.chipText).join(', ').replace(/, or /g,' or ');
    if(r.unread.length&&(changes||!st.scope.length)&&!ord&&!grp&&!multi) return {kind:'find',words:r.unread,said:r.unread.join(' ')};
    if((ord||grp)&&!multi){ // a ranking or sections over the clips it named (everything, when it named none)
      let set=pool; if(st.scope.length){ const R=H.resolve(Object.assign({},st,{verb:{k:'show'},arr:{}}),pool,cx); if(R.missing.length) return none(SKIM.missSay(R.missing[0])); set=R.set; if(!set.length) return none('none '+said0); }
      if(grp){ const B=SKIM.looseGroup(grp,set,ctx,H,LEN); if(!B) return none(grp==='motion'?'motion is not measured yet':'nothing to group by yet');
        if(B.length<2) return none((B[0].ids.length===N?'all '+N:clipsN(B[0].ids.length))+' · '+B[0].name);
        return {kind:'view',bands:B,how:'group',n:set.length,said:(said0?said0+' · ':'')+'by '+L.grpSay[grp],note:'by '+L.grpSay[grp]+' · '+B.length+' groups'}; }
      const key=ord[0], dir=ord[1], say=L.ordSay[key+' '+dir], val=it=>key==='date'?it.date:key==='ev'?it.ev:it[key], has=set.filter(it=>val(it)!=null), no=set.filter(it=>val(it)==null);
      if(!has.length) return none(({sharp:'sharpness',ev:'exposure',shake:'camera shake',shakeTo:'what Steady can do',dur:'length',date:'the time',bytes:'size'})[key]+' is not measured for these clips yet');
      const S=has.slice().sort((a,b)=>dir==='desc'?val(b)-val(a):val(a)-val(b)), top=topN?S.slice(0,topN):S, sup=say.replace(' first','');
      if(changes&&v.k==='mark'&&topN){ const want=v.v||null, ch=top.filter(it=>(it.mark||null)!==want), ids=ch.map(it=>it.id); if(!ids.length) return none(want?'already '+({keep:'kept',maybe:'maybes',cut:'cut'})[want]:'none of these are marked');
        const was=new Map(); ch.forEach(it=>{ const p=it.mark||null; if(!was.has(p)) was.set(p,[]); was.get(p).push(it.id); });
        return {kind:'marks',ch:c,plan:{ok:true,why:'',ops:[{op:'markAs',ids,v:want}],undo:[...was].map(([p,x])=>({op:'markAs',ids:x,v:p})),n:ids.length,report:(said0?said0+' · ':'')+(topN===1?'the '+sup:'the '+topN+' '+sup)+' · '+(want||'unmark')+' · '+clipsN(ids.length)+' · '+len(ch)}}; }
      const name=(said0?said0+' · ':'')+(topN?(topN===1?'the '+sup:'the '+top.length+' '+sup):say), bands=[{name,ids:top.map(it=>it.id)}]; if(!topN&&no.length&&!st.scope.length) bands.push({name:'not measured yet',ids:no.map(it=>it.id),quiet:true});
      return {kind:'view',bands,how:topN?(how||(topN<=1?'mark':'split')):'rank',n:top.length,said:name,note:topN?name:say}; }
    let p=c.plan;
    /* a mark with no one named: the clips selected, else the clips the view found, else the clip the cursor is on; "those" and "them" are never just the cursor's clip */
    if(!p.ok&&/^which clips\?/.test(p.why||'')){ const many=/\b(those|these|them|they|the rest|the others|others|ones)\b/i.test(String(text)), sel=ctx.selection&&ctx.selection.size?ctx.selection:env.view&&env.view.size?env.view:env.cur!=null&&!many?new Set([env.cur]):null; if(!sel&&many) return {kind:'none',n:0,note:'nothing is selected or found yet · nothing changed'}; if(sel){ const c2=H.chain(r.t+' ',items,Object.assign({},cx,{view:sel})); if(c2.plan.ok) return {kind:'marks',ch:c2,plan:c2.plan}; p=c2.plan; } }
    if(p.ok){ const nar=p.ops.find(o=>o.op==='narrow'), ch=p.ops.some(o=>o.op!=='narrow');
      if(ch||!nar) return p.ops.length?{kind:'marks',ch:c,plan:p}:none('');
      const S=nar.ids.map(id=>byId.get(id)).filter(Boolean), said=said0||(p.report||'').split(' · ')[0], tot=clipsN(S.length)+' · '+len(S);
      if(S.length===N&&!follow) return none('all '+N+(said?' · '+said:''));
      return {kind:'view',bands:[{name:said,ids:nar.ids.slice()}],how,n:S.length,said,note:count?S.length+' of '+N+' · '+len(S):tot}; }
    const why=String(p.why||'');
    if((v&&v.k==='best'&&!v.n)||/^best how many/.test(why)){ let set=pool; if(st.scope.length){ const R=H.resolve(Object.assign({},st,{verb:{k:'show'},arr:{}}),pool,cx); set=R.set; } const has=set.filter(it=>it.sharp!=null).sort((a,b)=>b.sharp-a.sharp); if(!has.length) return none('sharpness is not measured for these clips yet');
      return {kind:'view',bands:[{name:(said0?said0+' · ':'')+'sharpest first',ids:has.map(it=>it.id)}],how:'rank',n:has.length,said:(said0?said0+' · ':'')+'sharpest first',note:'sharpest first'}; }
    if(r.unread.length&&!st.scope.length) return {kind:'find',words:r.unread,said:r.unread.join(' ')};
    if(/^which clips\?/.test(why)) return none('no clip to '+(v&&v.v?v.v:'mark')+' yet');
    if(why===SKIM.restWhy) return none('nothing before this to take the rest of');
    if(/is not a word it knows/.test(why)) return {kind:'find',words:st.unknown.slice(),said:st.unknown.join(' ')};
    if(why==='no clips match') return none('none'+(said0?' '+said0:''));
    return Object.assign(none(why.split(/: say |: try /)[0]),{ch:c}); },
  // the strict reading over words made plain: a word it can't read is left out and the phrase read again (a filler word quietly, any
  // other kept as unread). t: what it read in the end.
  // The lines "short" and "long" are read against: 5 s and 1 min, unless the shoot has nothing past one of them. Then that word
  // means the shortest or the longest third of this shoot, at a whole second (6 clips or more, and lengths that differ).
  lenFit(items){ const A=SKIM_AT, D=items.map(it=>it.dur).filter(d=>d!=null&&d>0).sort((a,b)=>a-b), n=D.length, R=D.map(d=>Math.max(1,Math.round(d))), FIX={short:A.short,long:A.long};
    if(n<6||D[n-1]<D[0]*1.5) return FIX;
    // a line some clip is past: from the third's edge toward the middle until one is (clips tied at the longest are not "over" their own length)
    const up=()=>{ for(let k=Math.min(n-1,Math.floor(n*2/3));k>=0;k--) if(D[n-1]>R[k]) return R[k]; return null; }, dn=()=>{ for(let k=Math.floor(n/3);k<n;k++) if(D[0]<R[k]) return R[k]; return null; };
    const noLong=D[n-1]<=A.long, noShort=D[0]>=A.short, long=noLong?up():A.long; let short=noShort?dn():A.short;
    if(long==null||short==null) return FIX; if(short>=long){ const d=dn(); short=d!=null&&d<long?d:A.short<long?A.short:null; } // every clip a few seconds: its own thirds; two lengths only: the longer is long, none is short
    return short==null?FIX:{short,long}; },
  looseRun(t,pool,cx,H){ const unread=[], esc=w=>w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'); let c=H.chain(t+' ',pool,cx), guard=0;
    for(;;){ const U=[...new Set(c.Ps.flatMap(P=>P.st.unknown))]; if(!U.length||guard++>4) break;
      U.forEach(w=>{ const fix=SKIM_LOOSE.fill.has(w)||/^\d+$/.test(w)?'':SKIM.looseSpell(w,H.vocab?H.vocab():[]); if(!fix&&!SKIM_LOOSE.fill.has(w)&&!/^\d+$/.test(w)) unread.push(w); t=(' '+t+' ').replace(new RegExp('(\\s)'+esc(w)+'(?=\\s|[,;.!?])','g'),'$1'+fix).trim(); });
      t=t.replace(/\s{2,}/g,' ').replace(/^[,;\s]+|[,;\s]+$/g,''); c=H.chain(t+' ',pool,cx); }
    return {c,t,unread:[...new Set(unread)]}; },
  // a word of five letters or more that is one letter off a single word the line reads (two off from eight letters) is read as that word:
  // "vertcal", "undecied". Shorter words are never guessed: "sofa" is not soft.
  looseSpell(w,V,swap){ if(w.length<5) return ''; const lim=w.length>=8?2:1; let best='',bd=9,tie=false; for(const x of V){ if(x.includes(' ')||x.length<4||Math.abs(x.length-w.length)>lim||x[0]!==w[0]) continue; const d=looseLev(w,x,swap); if(d<bd){ bd=d; best=x; tie=false; } else if(d===bd&&x!==best) tie=true; } return bd<=lim&&!tie?best:''; },
  missSay:m=>(({sharp:'sharpness',ev:'exposure',shake:'camera shake',fix:'what Steady can do',measured:'crushed blacks and bumps',accidental:'brightness and sharpness',date:'the time',series:'the picture along the clip'})[m]||m)+' is not measured for these clips yet',
  // sections by something every clip carries; a clip that can't say goes last, under "not measured yet". null: nobody can say.
  looseGroup(key,set,ctx,H,LEN){ const B=new Map(), NM='not measured yet', put=(name,it,at,quiet)=>{ if(!B.has(name)) B.set(name,{name,ids:[],at,quiet:!!quiet}); B.get(name).ids.push(it.id); }, A=SKIM_AT, LS=LEN?LEN.short:A.short, LL=LEN?LEN.long:A.long;
    for(const it of set){ const h=it.date?new Date(it.date).getHours():null;
      if(key==='day'){ const d=H.dayOf(it,ctx); if(d) put('day '+d+' · '+H.dateOf(ctx,d),it,d); else put('no date',it,1e6,true); }
      else if(key==='hour'){ if(h!=null) put(String(h).padStart(2,'0')+':00',it,(H.dayOf(it,ctx)||0)*24+h); else put('no time',it,1e6,true); }
      else if(key==='part'){ if(h==null) put('no time',it,1e6,true); else { const k=h>=5&&h<11?0:h<15&&h>=11?1:h>=15&&h<18?2:h>=18&&h<21?3:4; put(['morning','midday','afternoon','evening','night'][k],it,k); } }
      else if(key==='mark'){ const k=['keep','maybe',null,'cut'].indexOf(it.mark||null); put(['kept','maybes','undecided','cuts'][k],it,k); }
      else if(key==='orient'){ if(it.tall==null) put(NM,it,9,true); else put(it.tall?'vertical':'horizontal',it,it.tall?0:1); }
      else if(key==='rate'){ if(it.fps==null) put(NM,it,1e6,true); else { const f=Math.round(it.fps); put(f+' fps'+(ctx.rate&&it.fps>=ctx.rate*A.slow?' · slow motion':''),it,f); } }
      else if(key==='res'){ const s=Math.min(it.w||0,it.h||0); if(!s) put(NM,it,9,true); else put(s>=2160?'4K':s>=1080?'HD':'under HD',it,s>=2160?0:s>=1080?1:2); }
      else if(key==='gamma'){ const g=it.gamma; put(g==null?'no profile':g==='none'?'Rec.709':g,it,g==null?9:g==='none'?5:0,g==null); }
      else if(key==='len'){ if(it.dur==null) put(NM,it,9,true); else put(it.dur<LS?'under '+secs(LS):it.dur<=LL?secs(LS)+' to '+secs(LL):'over '+secs(LL),it,it.dur<LS?0:it.dur<=LL?1:2); } // the lines the words "short" and "long" draw: under, over
      else if(key==='focus'){ if(it.sharp==null) put(NM,it,9,true); else put(it.sharp>=A.soft?'sharp':'soft',it,it.sharp>=A.soft?0:1); }
      else if(key==='light'){ if(it.ev==null) put(NM,it,9,true); else put(it.ev<=-A.stop?'dark':it.ev>=A.stop?'bright':'in between',it,it.ev<=-A.stop?0:it.ev>=A.stop?2:1); }
      else if(key==='motion'){ if(it.pan==null) put(NM,it,9,true); else put(it.motion==='shake'?(it.fix==='steady'?'shaky · fixable':'shaky'):it.pan>=A.pan?'pans':'steady',it,it.motion==='shake'?(it.fix==='steady'?0.5:0):it.pan>=A.pan?1:2); }
      else if(key==='take'){ if(it.take) put('same view · '+it.take.n+' takes · from '+new Date(byTake(set,it.take.k)).toTimeString().slice(0,5),it,it.take.k); else put('on their own',it,1e6,true); }
      else if(key==='chapter'){ if(it.chapter!=null) put('scene '+(it.chapter+1),it,it.chapter); else put(NM,it,1e6,true); }
      else return null; }
    const out=[...B.values()].sort((a,b)=>a.at-b.at).map(b=>b.quiet?{name:b.name,ids:b.ids,quiet:true}:{name:b.name,ids:b.ids});
    return out.length&&out.some(b=>b.name!==NM)?out:null; }
};
const looseLev=(a,b,swap)=>{ let pp=null, p=[...Array(b.length+1).keys()]; for(let i=1;i<=a.length;i++){ const c=[i]; for(let j=1;j<=b.length;j++){ c[j]=Math.min(p[j]+1,c[j-1]+1,p[j-1]+(a[i-1]===b[j-1]?0:1)); if(swap&&pp&&i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1]) c[j]=Math.min(c[j],pp[j-2]+1); } pp=p; p=c; } return p[b.length]; };
const byTake=(set,k)=>{ let t=Infinity; for(const it of set) if(it.take&&it.take.k===k&&it.date!=null&&it.date<t) t=it.date; return t===Infinity?0:t; };
// the loose reading's words (data): other ways of saying the line's own words, padding it may leave out, and the measures an order or sections go by
const SKIM_LOOSE=(()=>{
  const sup={sharpest:['sharp','desc'],crispest:['sharp','desc'],clearest:['sharp','desc'],softest:['sharp','asc'],blurriest:['sharp','asc'],longest:['dur','desc'],shortest:['dur','asc'],newest:['date','desc'],latest:['date','desc'],oldest:['date','asc'],earliest:['date','asc'],
    darkest:['ev','asc'],dimmest:['ev','asc'],brightest:['ev','desc'],lightest:['ev','desc'],shakiest:['shake','desc'],wobbliest:['shake','desc'],steadiest:['shake','asc'],smoothest:['shake','asc'],biggest:['bytes','desc'],largest:['bytes','desc'],heaviest:['bytes','desc'],smallest:['bytes','asc']};
  const num={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,couple:2,few:3,dozen:12};
  return {sup,num,supRe:Object.keys(sup).join('|'),numRe:Object.keys(num).join('|'),
    by:{sharpness:['sharp','desc'],focus:['sharp','desc'],detail:['sharp','desc'],softness:['sharp','asc'],blur:['sharp','asc'],length:['dur','desc'],duration:['dur','desc'],runtime:['dur','desc'],time:['date','asc'],date:['date','asc'],clock:['date','asc'],age:['date','desc'],
      brightness:['ev','desc'],exposure:['ev','desc'],light:['ev','desc'],darkness:['ev','asc'],shake:['shake','desc'],shakiness:['shake','desc'],motion:['shake','desc'],movement:['shake','desc'],steadiness:['shake','asc'],stability:['shake','asc'],forecast:['shakeTo','asc'],size:['bytes','desc']},
    ordSay:{'sharp desc':'sharpest first','sharp asc':'softest first','dur desc':'longest first','dur asc':'shortest first','date desc':'newest first','date asc':'oldest first','ev asc':'darkest first','ev desc':'brightest first','shake desc':'shakiest first','shake asc':'steadiest first','shakeTo asc':'steadiest after Steady first','shakeTo desc':'shakiest after Steady first','bytes desc':'biggest first','bytes asc':'smallest first'},
    grp:{day:'day',date:'day',hour:'hour',daypart:'part',mark:'mark',decision:'mark',status:'mark',verdict:'mark',orientation:'orient',shape:'orient',aspect:'orient',format:'orient',fps:'rate',rate:'rate',speed:'rate',resolution:'res',profile:'gamma',gamma:'gamma',
      length:'len',duration:'len',focus:'focus',sharpness:'focus',softness:'focus',blur:'focus',exposure:'light',brightness:'light',light:'light',lighting:'light',motion:'motion',movement:'motion',shake:'motion',shakiness:'motion',steadiness:'motion',stability:'motion',take:'take',view:'take',scene:'chapter',chapter:'chapter',moment:'chapter'},
    grpSay:{day:'day',hour:'hour',part:'time of day',mark:'mark',orient:'shape',rate:'frame rate',res:'size',gamma:'profile',len:'length',focus:'focus',light:'exposure',motion:'motion',take:'takes',chapter:'scene'},
    // other ways to say the line's own words, most particular first. A verb here is only ever one of the three marks: nothing is deleted.
    syn:[
      // (2026-12-07, the owner's compound sentence) "keep it warm for all clips", "order based on subject sharpness"
      [/\b(?:give|add) (it|this|them|things|everything|the (?:look|picture|clips|footage)|all (?:the |my )?clips) (?:(?:a (?:bit|little|touch|tad) of|some|a little|a touch of|more) )?(warm|bright)(?:th|ness)\b/g,(m,o,w)=>(/^(?:it|this|them)$/.test(o)?' ':' all clips ')+w+'er '],[/\b(warm|cool) (it|this|them|things|everything|the (?:look|picture|clips|footage)|all (?:the |my )?clips) (?:up|down)?(?: ?(?:a (?:bit|little|touch|tad)|slightly|a little))?(?=\s|$)/g,(m,w,o)=>(/^(?:it|this|them)$/.test(o)?' ':' all clips ')+w+'er '],
      [/\b(?:keep|make|get|have|give|leave) (?:it|them|things|everything|the (?:look|colou?rs?|grade|picture)|the whole thing) (?:all )?(?:a (?:bit|little|touch|tad) |slightly |nice and )?(warm|cool|bright|dark)(?:er)?\b/g,' $1er '],
      [/\b(?:based on|according to|in order of|ordered by|sorted by|going by)\b/g,' by '],[/\b(?:subject(?:'s)? sharpness|sharpness of (?:the |my )?subjects?|how sharp (?:the |my )?subjects? (?:is|are))\b/g,' sharpness '],[/\bsubject(?:'s)? (?=sh\w{5,8}\b|focus\b)/g,' '],[/[“”"]/g,' '],
      [/\b(?:time of (?:the )?day|part of (?:the )?day)\b/g,' daypart '],[/\bframe ?rates?\b/g,' fps '],[/\bhow sharp\b/g,' sharpness '],[/\bby how long\b/g,' by length '],[/\bhow (?:dark|bright)\b/g,' exposure '],[/\b(?:steadiest|most steady|most stable|steadiness|stability|how steady|steady) (?:after|once|with|when) (?:(?:the|a) )?(?:steady|steadied|steadying|fixed|fix|stabili[sz](?:ed|ing|ation|er))\b/g,' by forecast '],[/\b(?:can(?:'|’)?t|cannot|can not|won(?:'|’)?t) be (?:steadied|fixed|stabili[sz]ed)\b/g,' unfixable '],[/\bhow (?:shaky|steady)\b/g,' motion '],[/\bfile ?size\b/g,' size '],[/\b(?:picture|colou?r) profile\b/g,' profile '],
      [/\b(?:in )?(?:time|shot|capture|shooting|chronological) order\b|\bchronological(?:ly)?\b|\bas (?:they were |it was )?shot\b/g,' oldest first '],
      [/\bstill\s+(?=(?:undecided|unmarked|not|to|left|need|needs|haven|hasn|have|unsorted|unreviewed|untouched)\b)/g,' '],[/\bmost recent\b/g,' newest '],[/\b(?:most in focus|most sharp|best focus(?:ed)?|most detail(?:ed)?)\b/g,' sharpest '],[/\b(?:least sharp|worst focus(?:ed)?|most (?:blurry|blurred|soft))\b/g,' softest '],[/\b(?:most (?:shaky|shake)|least (?:steady|stable))\b/g,' shakiest '],[/\b(?:most (?:steady|stable)|least (?:shaky|shake))\b/g,' steadiest '],
      [/\b(a|an|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:whole\s+|full\s+)?(s|sec|secs|seconds?|min|mins|minutes?)\b/g,(m,n,u)=>' '+({a:1,an:1,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10})[n]+' '+u+' '],[/\bhalf a (?:min|minute)\b/g,' 30 s '],
      [/(\d\s*(?:s|sec|secs|seconds?|min|mins|minutes?))\s+(?:long|in length)\b/g,'$1 '],[/\b(?:at least|no less than|a minimum of|min(?:imum)?(?: of)?)\s+(?=\d)/g,' over '],[/\b(?:at most|up to|no more than|a maximum of|max(?:imum)?(?: of)?|within)\s+(?=\d)/g,' under '],
      [/\bhave ?n[o']?t (?:been )?(?:decided|marked|sorted|looked at|reviewed|gone through|touched|seen)(?: (?:on|yet))?\b|\bnot (?:yet )?(?:decided|marked|reviewed|sorted)(?: (?:on|yet))?\b|\b(?:unreviewed|unsorted|untouched)\b|\bwhat(?:'s| is)? left\b|\b(?:ones |clips )?left(?: to (?:do|go|sort|mark|review))\b|\bstill to (?:do|go|sort)\b/g,' undecided '],
      [/\b(?:have|has|had|did|does|do|was|were|is|are|ca|wo|would|could|should)n'?t\b|\bcannot\b|\b(?:have|has|had|did|was|were) not\b|\byet to (?:be )?/g,' not '], // a "not" however it is said: never dropped, or the phrase would read as its opposite
      [/\b(?:can|could|should|may|shall) (?:i|we)\b/g,' '],[/\b(?:hide|exclude|skip|leave out|ignore|anything but|everything but|all but)\b/g,' not '],
      // a mark said of clips, not to them, names clips and never marks any: "clips i didn't keep", "what i cut", "not cut"
      [/\bnot\s+(keep|kept|cut|maybe|marked?)\b/g,(m,w)=>' not '+({keep:'kept',kept:'kept',cut:'cuts',maybe:'maybes',mark:'decided',marked:'decided'})[w]+' '],[/\b(?:i|we)(?:'ve| have| had| already| just)*\s+(kept|keep|cut|marked)\b/g,(m,w)=>' '+({kept:'kept',keep:'kept',cut:'cuts',marked:'decided'})[w]+' '],
      [/\b(?:slow[ -]?mo(?:tion)?|slo[ -]?mo|high[ -]speed|overcranked)\b/g,' slow motion '],
      [/\b(?:wobbly|jittery|jittering|bumpy|unstable|unsteady|shakey|jerky|juddery|hand[ -]?held)\b/g,' shaky '],
      [/\b(?:smooth|stabili[sz]ed|rock steady|on (?:a |the )?tripod|tripod|locked[ -]off|locked down)\b/g,' steady '],
      [/\b(?:fuzzy|unfocus+ed|out[ -]of[ -]focus|not (?:in focus|sharp)|missed focus|focus missed|smeared|mushy)\b/g,' soft '],
      [/\b(?:crisp|tack sharp|in[ -]focus|nice and sharp)\b/g,' sharp '],
      [/\b(?:too dark|under[ -]?exposed|murky|gloomy|muddy|pitch black)\b/g,' dark '],
      [/\b(?:too bright|over[ -]?exposed|blown(?: out)?|washed out|burnt out)\b/g,' bright '],
      [/\b(?:the\s+)?(darker|brighter|lighter)\s+(ones|clips|shots|takes|stuff|footage|videos)\b/g,(m,w)=>w==='darker'?' dark ':' bright '],
      [/\b(?:in portrait|portrait|upright|9[:x]16|for (?:reels|tiktok|shorts|stories)|phone[ -]shaped)\b/g,' vertical '],[/\b(?:in landscape|landscape|16[:x]9|sideways)\b/g,' horizontal '],
      [/(^\s*|[,;]\s*|\b(?:then|and|please|pls|you|just|now|ahead and|let'?s)\s+)(?:trash|bin|dump|junk)\s+(?=(?:the|all|every|these|those|them|any|my)\b)/g,'$1 cut '],
      [/\b(?:get rid of|throw (?:away|out)|chuck(?: out)?|delete|remove|kill|nuke|scrap|axe|say no to)\b/g,' cut '],[/\b(?:save|hold on ?to|hang on ?to)\b/g,' keep '],[/\b(?:clear|reset|remove|take off|wipe) (?:the |their |all )?marks?\b/g,' unmark '],
      [/\b(?:garbage|trash|rubbish|duds?|unusable|useless|throwaways?|misfires?|butt dials?|shot by (?:accident|mistake)|by accident|by mistake)\b/g,' accidental '],
      [/\b(?:what|which)(?: ones| clips| shots)? (?:did|have|had) (?:i|we) (?:pick(?:ed)?|cho(?:o)?sen?|chose|select(?:ed)?|keep|kept|liked?|go(?:ne)? with)\b|\b(?:my )?(?:choices|chosen(?: ones)?|picked(?: ones)?)\b/g,' kept '],
      [/\b(?:favou?rites?|favs?|selects|good ones|winners|(?:the )?ones i (?:like|love|kept|picked)|what i(?:'ve| have)? (?:kept|picked)|my (?:picks|keeps|keepers)|picks)\b/g,' kept '],
      [/\b(?:rejects|rejected|tossed|binned|what i(?:'ve| have)? cut|thrown out)\b/g,' cuts '],[/\b(?:unsure|not sure about|on the fence|question marks?|iffy)\b/g,' maybes '],
      [/\b(?:good|usable|decent|keepable|worth keeping|solid|great|nice)(?: (?:ones|clips|shots|takes|stuff|footage|videos))?\b/g,' sharp not dark not bright not accidental '],[/\b(?:bad|awful|terrible|ugly|rough|poor|dodgy|ropey)(?: (?:ones|clips|shots|takes|stuff|footage|videos))?\b/g,' soft dark bright '],
      [/\b(?:tiny|brief|blips?|snippets?|very short|super short|really short)\b/g,' short '],
      [/\b(?:lengthy|(?:really |very |super )?long(?: (?:ones|clips|shots|takes|stuff|footage|videos))?)\b(?! (?:than|takes))/g,' long takes '],
      [/\b(?:this morning|in the am|sunrise|dawn)\b/g,' morning '],[/\b(?:tonight|after dark|at night|night ?time)\b/g,' night '],[/\b(?:lunch ?time|around noon)\b/g,' midday '],[/\b(?:sunset|dusk|golden hour)\b/g,' evening '],
      [/\b(?:can|could|would|will) (?:you|u|we|i)\b|\bi(?:'d| would) like(?: to)?\b|\bi (?:want|wanna|need)(?: to)?\b|\b(?:show|give|get|find|tell|bring|fetch) me\b|\blet me see\b|\b(?:is|are) there\b|\bdo i have\b|\bhave i got\b|\blook(?:ing)? for\b|\b(?:kind|sort) of\b|\ba (?:bit|little|lot)\b|\bway too\b|\bout of\b|\bgo ahead and\b|\bi(?:'ve| have) (?:got|shot|filmed|taken)\b|\bthat (?:i|we) (?:shot|filmed|took)\b/g,' ']],
    fill:new Set(('too quite pretty super totally anything something stuff thing things bits bit little lil lot lots bunch few several whole entire is are was were be been am do does did have has had it them they this here there who whose whom what where when how why look looks looking looked seem seems check list display gimme show find shown shows showing '+
      'can could would will should might may want wanna need like id im now actually basically bro man dude lol tbh hey hi ok okay thanks thank ty lumina skim filmed recorded taken shot shots clips clip videos video footage file files which that thats if whether about currently right kind sort way more most less least much many '+
      'separate separated split highlight highlighted outline circle float move moved group grouped sorted sort rank ranked order ordered arrange arranged pile piles sections section bands buckets groups stacks different same other another again though tho anyway each every by per into versus vs than as an be go going doing got getting use using used first last next top bottom '+
      'please today yesterday were was im its ones one two three four five six seven eight nine ten s').split(' '))};
})();

// ---- Edit (stills): the same line over the look ------------------------------------------------------
// Who: this photo unless said (selected, kept, the burst, this scene, day N, everything), and a region of the photo (sky, subject,
// background, people: the page's mask layers, by role). What: a slider said relatively (a bit warmer, shadows up, much more contrast)
// or absolutely (contrast to 20, exposure +0.3), auto, reset, copy look / paste look, crop 4:5, rotate left. Steps fold into one op.
// A photo record: {id, lk (the key its look is stored under: kept frames of one burst share one), look (the page's look object),
// wb0, tint0 (as shot), ar, kept, row (scene), stack (burst), date, body, lens, auto (the page's Auto for it, when it has one)}.
// ctx: cursor {id,row,stack}, selection [ids], clip (the copied look), masks (the mask ids found in the photo open, or null: not asked).
// ops: looks (set: [{id, look}], the whole look each photo ends with; the page writes them as one undo step), lookCopy (look).
// Keys, ranges and resets are the page's (Edit v23 SL / EFX / MLOC) and LookString's; a mask takes LookString's Local.keys only.
const EDIT_K={ev:['exposure',-5,5,[0.15,0.3,0.6],0],wb:['temperature',2500,10000,[200,400,800],null],tint:['tint',-150,150,[5,10,20],null],con:['contrast',-100,100,[6,12,24],0],
  hl:['highlights',-100,100,[10,20,40],0],sh:['shadows',-100,100,[10,20,40],0],wh:['whites',-100,100,[10,20,40],0],bl:['blacks',-100,100,[10,20,40],0],
  sat:['saturation',-100,100,[6,12,24],0],vib:['vibrance',-100,100,[6,12,24],0],clr:['clarity',-100,100,[6,12,24],0],shp:['sharpening',0,150,[10,20,40],40],nr:['noise reduction',0,100,[10,20,40],0],vig:['vignette',-100,100,[10,20,40],0]};
const EDIT_MK=['ev','con','hl','sh','wh','bl','vib','sat','clr'], EDIT_RAT={'1:1':1,'4:5':0.8,'3:2':1.5,'16:9':16/9};
const EDIT_NOUN={exposure:['ev',1],brightness:['ev',1],temperature:['wb',1],temp:['wb',1],warmth:['wb',1],'white balance':['wb',1],tint:['tint',1],contrast:['con',1],highlights:['hl',1],shadows:['sh',1],whites:['wh',1],blacks:['bl',1],
  saturation:['sat',1],vibrance:['vib',1],clarity:['clr',1],sharpening:['shp',1],sharpness:['shp',1],'noise reduction':['nr',1],denoise:['nr',1],noise:['nr',-1],vignette:['vig',-1],vignetting:['vig',-1],
  saturated:['sat',1],vibrant:['vib',1],vivid:['vib',1],contrasty:['con',1],punch:['con',1],warm:['wb',1],cool:['wb',-1],bright:['ev',1],dark:['ev',-1],magenta:['tint',1],green:['tint',-1]}; // "more vignette" darkens the corners (vig down), "less noise" raises noise reduction
const EDIT_ADJ={brighter:['ev',1],lighter:['ev',1],darker:['ev',-1],warmer:['wb',1],cooler:['wb',-1],colder:['wb',-1],punchier:['con',1],contrastier:['con',1],flatter:['con',-1],sharper:['shp',1],crisper:['clr',1],softer:['clr',-1],
  pinker:['tint',1],greener:['tint',-1],richer:['sat',1],muted:['sat',-1],duller:['sat',-1]};
const EDIT_AMT=[['a bit',0],['a little',0],['a touch',0],['a tad',0],['a hair',0],['slightly',0],['bit',0],['little',0],['a lot',2],['a bunch',2],['much',2],['lots',2],['way',2],['far',2],['really',2],['very',2]];
const EDIT_UP={raise:1,lift:1,boost:1,increase:1,add:1,more:1,lower:-1,reduce:-1,decrease:-1,less:-1}, EDIT_REG={sky:'sky',skies:'sky',subject:'subject',background:'background',backdrop:'background',people:'person-1',person:'person-1'};
const EDIT_RN={sky:'sky',subject:'subject',background:'background','person-1':'person 1'};
const eNum=w=>{ const m=/^([+\-−]?)(\d+(?:\.\d+)?|\.\d+)(k|ev|%)?$/.exec(w||''); return m?{n:+m[2]*(m[1]==='-'||m[1]==='−'?-1:1),signed:!!m[1]}:null; };
const eFmt=(k,v)=>k==='ev'?(v>0?'+':v<0?'−':'')+Math.abs(v).toFixed(2):k==='wb'?Math.round(v)+' K':EDIT_K[k][1]>=0?String(Math.round(v)):(v>0?'+':v<0?'−':'')+Math.abs(Math.round(v));
const eBy=(k,v)=>(v>0?'+':'−')+(k==='ev'?Math.abs(v).toFixed(2):Math.abs(Math.round(v)))+(k==='wb'?' K':'');
const eEq=(a,b)=>{ const s=o=>JSON.stringify(o,(k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.keys(v).sort().reduce((r,x)=>(r[x]=v[x],r),{}):v); return s(a)===s(b); };
const EDIT={
  words:{
    stop:PICK.stop.filter(w=>w!=='subject'&&w!=='subjects').concat(['photo','photos','frame','frames','shot','shots','image','make','set','look','settings','edit','by','as','than','here','just','only','also','too','this']),
    not:[],
    scope:[ // who (read from this table), and every other word the line reads (read by EDIT.read; listed here so tab can finish them)
      {k:'where',v:'this',w:['this photo','this one','this frame','current photo']},
      {k:'where',v:'selection',w:['selected','selection']},
      {k:'where',v:'stack',w:['burst','the burst','this burst','stack','this stack','bursts']},
      {k:'where',v:'row',w:['scene','this scene','the scene']},
      {k:'where',v:'all',w:['everything','all','all photos','whole shoot','every photo']},
      {k:'keep',v:true,w:['kept','keepers','picks']},
      ...Object.keys(EDIT_ADJ).concat(Object.keys(EDIT_NOUN).slice(0,22),['sky','subject','background','people','auto','reset','copy look','paste look','crop 4:5','crop 1:1','crop 3:2','crop 16:9','crop original','rotate left','rotate right','same']).map(w=>({k:'ed',v:{t:'noun',w},w:[w]}))
    ],
    verb:[], says:[], scene:{}, group:{}, arr:[], orderBy:{}, noop:['please']
  },
  qk:[],
  test:{ed:()=>true,
    where:(it,v,ctx)=>{ const c=ctx.cursor||{}; return v==='all'?true:v==='this'?it.id===c.id:v==='row'?c.row!=null&&it.row===c.row:v==='stack'?c.stack!=null&&it.stack===c.stack:!!ctx.selection&&[...ctx.selection].includes(it.id); }},
  say:{where:{this:'this photo',selection:'selected',stack:'the burst',row:'this scene',all:'everything'},keep:{true:'kept',false:'not kept'}},
  chip:c=>c.k==='ed'?EDIT.actSay(c.v):null,
  word:c=>c.k==='ed'?EDIT.actSay(c.v):null,
  field:c=>c.k==='time'||c.k==='part'||c.k==='day'?'date':null,
  actSay:a=>a.t==='region'?EDIT_RN[a.r]:a.t==='set'?(a.to!=null?EDIT_K[a.key][0]+' '+eFmt(a.key,a.to):EDIT_K[a.key][0]+' '+(a.by!=null?eBy(a.key,a.by):(a.dir>0?'up':'down')+(a.amt===0?' a bit':a.amt===2?' a lot':''))):a.t==='reset'?'reset'+(a.key?' '+EDIT_K[a.key][0]:a.r?' '+EDIT_RN[a.r]:''):a.t==='crop'?'crop '+a.r:a.t==='rot'?'rotate '+(a.d>0?'right':'left'):a.t==='noun'?a.w:a.t==='copy'?'copy look':a.t==='paste'?'paste look':a.t,
  // one phrase of what → a token: {t:'set', key, dir, amt (0 a bit, 1, 2 a lot) | by (a signed amount) | to (a value)}, a region, or a command
  read(words,i){ const W=k=>words[k]||'', tok=(v,len)=>({tok:{t:'scope',k:'ed',v,say:''},len});
    const amtAt=k=>{ for(const [p,a] of EDIT_AMT){ const L=p.split(' ').length; if(words.slice(k,k+L).join(' ')===p) return {a,len:L}; } return null; };
    const nounAt=k=>{ const two=W(k)+' '+W(k+1); return EDIT_NOUN[two]?{e:EDIT_NOUN[two],len:2}:EDIT_NOUN[W(k)]?{e:EDIT_NOUN[W(k)],len:1}:null; };
    const tail=(k,v)=>{ if(W(k)==='by') k++; const n=eNum(W(k)); if(n&&v.t==='set'){ v.by=v.dir*Math.abs(n.n); return k+1; } const a=amtAt(k); if(a&&v.amt==null){ v.amt=a.a; return k+a.len; } return W(k-1)==='by'?k-1:k; }; // warmer 300, shadows up a lot
    const w=W(i); let j=i, amt=null; const a0=amtAt(i); if(a0){ amt=a0.a; j+=a0.len; }
    if(EDIT_ADJ[W(j)]){ const [key,dir]=EDIT_ADJ[W(j)], v={t:'set',key,dir}; if(amt!=null) v.amt=amt; return tok(v,tail(j+1,v)-i); }                  // a bit warmer, darker
    if(EDIT_UP[W(j)]){ let k=j+1; if(W(k)==='the') k++; const n=nounAt(k); if(n){ const v={t:'set',key:n.e[0],dir:EDIT_UP[W(j)]*n.e[1]}; if(amt!=null) v.amt=amt; return tok(v,tail(k+n.len,v)-i); } } // much more contrast, lift the shadows
    if(a0) return null;
    const n=nounAt(i); if(n){ const key=n.e[0], k=i+n.len, x=W(k);
      if(x==='up'||x==='down'){ const v={t:'set',key,dir:(x==='up'?1:-1)}; return tok(v,tail(k+1,v)-i); }                                                 // shadows up, highlights down 20
      if(x==='by'&&eNum(W(k+1))){ const m=eNum(W(k+1)); return tok({t:'set',key,dir:m.n<0?-1:1,by:m.n},k+2-i); }                                       // contrast by -10
      const at=x==='to'||x==='at'||x==='='?k+1:k, m=eNum(W(at)); if(m) return tok({t:'set',key,to:m.n},at+1-i);                                          // contrast to 20, exposure +0.3
      return tok({t:'noun',w:words.slice(i,k).join(' '),key},n.len); }
    if(EDIT_REG[w]) return tok({t:'region',r:EDIT_REG[w]},1);
    if(w==='reset'||w==='clear'){ let k=i+1; if(W(k)==='the') k++; const r=nounAt(k); if(r) return tok({t:'reset',key:r.e[0]},k+r.len-i); if(EDIT_REG[W(k)]) return tok({t:'reset',r:EDIT_REG[W(k)]},k+1-i); return tok({t:'reset'},1+(W(i+1)==='all'||W(i+1)==='everything'?1:0)); }
    if(w==='auto') return tok({t:'auto'},1);
    if(w==='copy'||w==='paste') return tok({t:w},1); // "look", "settings" after it are words that only join
    if(w==='uncrop') return tok({t:'crop',r:'original'},1);
    if(w==='crop'){ let x=W(i+1), len=2; if(x==='to'){ x=W(i+2); len=3; } const r=x==='square'?'1:1':x==='original'||x==='none'||x==='off'||x==='full'?'original':x.replace(/[x\/]/,':'); return /^\d+:\d+$/.test(r)||r==='original'?tok({t:'crop',r},len):tok({t:'crop',r:null},1); }
    if((w==='rotate'||w==='turn')&&(W(i+1)==='left'||W(i+1)==='right')) return tok({t:'rot',d:W(i+1)==='right'?1:-1},2);
    if(w==='same') return tok({t:'same'},1+(/^(thing|again)$/.test(W(i+1))?1:0));
    return null; },
  def:(k,it)=>k==='wb'?(it.wb0||5500):k==='tint'?(it.tint0||0):EDIT_K[k][4],
  // one change on one look: {L} (the look after), {v} (the value it lands on, for the line), or {err}
  act(L,it,a,reg,ctx){ L=Object.assign({},L);
    if(a.t==='set'){ const K=EDIT_K[a.key], pr=a.key==='ev'?100:1, fit=v=>Math.round(Math.max(K[1],Math.min(K[2],v))*pr)/pr, step=a.by!=null?a.by:a.dir*K[3][a.amt==null?1:a.amt];
      if(reg){ if(!EDIT_MK.includes(a.key)) return {err:'a region can’t take '+K[0]+': it takes '+EDIT_MK.map(k=>EDIT_K[k][0]).join(', ')};
        const list=(L.masks||[]).map(m=>Object.assign({},m)), at=list.findIndex(m=>m.id===reg), m=at>=0?list[at]:{id:reg}, v=fit(a.to!=null?a.to:(m[a.key]||0)+step); if(v) m[a.key]=v; else delete m[a.key]; if(at<0) list.push(m);
        const keep=list.filter(x=>Object.keys(x).length>1); if(keep.length) L.masks=keep; else delete L.masks; return {L,v}; }
      const d=EDIT.def(a.key,it), v=fit(a.to!=null?a.to:(L[a.key]!=null?L[a.key]:d)+step); if(v===d) delete L[a.key]; else L[a.key]=v; return {L,v}; }
    if(a.t==='reset'){ if(a.key){ if(reg){ const list=(L.masks||[]).map(m=>Object.assign({},m)), m=list.find(m=>m.id===reg); if(m) delete m[a.key]; const keep=list.filter(x=>Object.keys(x).length>1); if(keep.length) L.masks=keep; else delete L.masks; } else delete L[a.key]; return {L}; }
      const r=a.r||reg; if(r){ const keep=(L.masks||[]).filter(m=>m.id!==r); if(keep.length) L.masks=keep; else delete L.masks; return {L}; } return {L:{}}; }
    if(a.t==='auto') return it.auto?{L:Object.assign(L,it.auto)}:{err:'auto'};
    if(a.t==='paste'){ if(!ctx.clip) return {err:'copy a look first: copy look, then paste on the burst'}; const N=Object.assign({},ctx.clip); if(L.crop) N.crop=L.crop; if(L.rot) N.rot=L.rot; delete N.fix; if(L.fix) N.fix=L.fix; /* what was taken out of a photo is that photo's */ return {L:N}; }
    if(a.t==='crop'){ if(a.r==='original'){ delete L.crop; return {L}; } const r=EDIT_RAT[a.r], A=it.ar||1.5, c=L.crop||{x:0,y:0,w:1,h:1,ang:0}; if(!r) return {err:'crop takes 1:1, 4:5, 3:2, 16:9 or original'};
      let w=c.w, h=w*A/r; if(h>c.h){ h=c.h; w=h*r/A; } const f=x=>+x.toFixed(4); L.crop=Object.assign({},c,{ratio:a.r,w:f(w),h:f(h),x:f(Math.max(0,Math.min(1-w,c.x+c.w/2-w/2))),y:f(Math.max(0,Math.min(1-h,c.y+c.h/2-h/2)))}); return {L}; }
    if(a.t==='rot'){ const r=((L.rot||0)+a.d*90+360)%360; if(r) L.rot=r; else delete L.rot; return {L}; }
    return {err:''}; },
  // the steps as one plan: each step's changes land on a working copy of the looks, so a later step (and "same") builds on the ones before
  fold(sts,items,ctx,H){ const no=(why,k)=>({ok:false,why:(sts.length>1&&k!=null?'step '+(k+1)+': ':'')+why,ops:[],undo:[],n:0,report:''}), key=it=>it.lk!=null?it.lk:it.id, cur=ctx.cursor?items.find(it=>it.id===ctx.cursor.id):null;
    const W=new Map(items.map(it=>[key(it),JSON.parse(JSON.stringify(it.look||{}))])), done=[], reports=[], ns=[]; let who=null, whoSay='', clip=ctx.clip||null, copied=null, any=false;
    for(let k=0;k<sts.length;k++){ const st=sts[k], whoC=st.scope.filter(c=>c.k!=='ed'), acts=st.scope.filter(c=>c.k==='ed').map(c=>c.v);
      if(st.unknown.length) return no('"'+st.unknown[0]+'" is not a word it knows',k);
      if(whoC.length){ const r=H.resolve({scope:whoC,verb:{k:'show'},unknown:[]},items,ctx); if(r.missing.length) return no('the photos here carry no date: day '+((whoC.find(c=>c.k==='day')||{}).v||'')+' can’t be read',k);
        if(!r.set.length) return no(whoC.some(c=>c.k==='where'&&c.v==='stack')&&!(ctx.cursor&&ctx.cursor.stack!=null)?'this photo is not in a burst':whoC.some(c=>c.k==='where'&&c.v==='selection')?'no photos are selected: ⇧-click the strip':'no photos match '+whoC.map(H.chipText).join(', '),k);
        who=r.set; whoSay=whoC.length===1&&whoC[0].k==='where'&&whoC[0].v==='this'?'':whoC.map(H.chipText).join(', '); }
      if(!who){ if(!cur) return no('no photo is open',k); who=[cur]; }
      const seen=new Set(), L=who.filter(it=>!seen.has(key(it))&&seen.add(key(it))), out=whoSay?[whoSay]:[]; let reg=null;
      const run=(a,r,list)=>{ const vals=new Set(); let miss=0; for(const it of list){ const x=EDIT.act(W.get(key(it)),it,a,r,Object.assign({},ctx,{clip})); if(x.err==='auto'){ miss++; continue; } if(x.err!=null) return x.err||'nothing to do'; W.set(key(it),x.L); if(x.v!=null) vals.add(x.v); }
        if(miss) return miss===list.length&&list.length===1?'auto has not measured this photo yet: try again in a moment':'auto has not measured '+miss+' of these '+list.length+' photos yet';
        if(a.t==='set') out.push(EDIT_K[a.key][0]+' '+(vals.size===1?eFmt(a.key,[...vals][0]):a.to!=null?eFmt(a.key,a.to):eBy(a.key,a.by!=null?a.by:a.dir*EDIT_K[a.key][3][a.amt==null?1:a.amt])+' each')); else out.push(EDIT.actSay(a)); return null; };
      for(const a of acts){
        if(a.t==='region'){ if(Array.isArray(ctx.masks)&&L.length===1&&cur&&L[0].id===cur.id&&!ctx.masks.includes(a.r)) return no('no '+EDIT_RN[a.r]+' found in this photo',k); reg=a.r; out.push(EDIT_RN[a.r]); continue; }
        if(a.t==='noun') return no(a.key?EDIT_K[a.key][0]+' how? say up, down, or a number: '+a.w+' up, '+a.w+' to 20':'"'+a.w+'" needs more: '+(a.w==='crop'?'crop 4:5':a.w),k);
        if(a.t==='crop'&&!a.r) return no('crop takes 1:1, 4:5, 3:2, 16:9 or original',k);
        if(a.t==='copy'){ if(!cur) return no('no photo is open',k); const c=Object.assign({},W.get(key(cur))); delete c.crop; delete c.rot; delete c.fix; clip=copied=c; out.push('copy look'); any=true; continue; }
        if(a.t==='same'){ if(!done.length) return no('same as what? say a change first: sky darker, then same on the burst',k);
          const o0=out.length; for(const d of done){ const list=L.filter(it=>!d.keys.has(key(it))); if(!list.length) continue; const e=run(d.a,d.r,list); if(e) return no(e,k); list.forEach(it=>d.keys.add(key(it))); } out.length=o0; out.push('same'); continue; }
        const e=run(a,reg,L); if(e) return no(e,k); done.push({a,r:reg,keys:new Set(L.map(key))}); }
      if(acts.some(a=>a.t!=='region')) any=true; reports.push(out.join(' · ')); ns.push(who.length); }
    if(!any) return no(reports.filter(Boolean).length?'say what to change: warmer, shadows up, contrast to 20, auto, reset':'');
    const set=[], ch=new Set(); for(const it of items){ const k=key(it); if(ch.has(k)) continue; if(!eEq(W.get(k),it.look||{})){ ch.add(k); set.push({id:it.id,look:W.get(k)}); } }
    const n=items.filter(it=>ch.has(key(it))).length, ops=(set.length?[{op:'looks',set}]:[]).concat(copied?[{op:'lookCopy',look:copied}]:[]);
    if(!ops.length) return no('nothing changes: '+reports.join(' → ')+' is already so');
    return {ok:true,why:'',ops,undo:set.length?[{op:'looks',restore:true}]:[],n,ns,report:reports.join(' → ')+(set.length?' · '+n+' photo'+(n===1?'':'s'):'')}; },
  plan(st,items,ctx,H){ return EDIT.fold([st],items,ctx,H); },
  // steps: then, and then, after that, a semicolon, or a comma. A step that says no one works on the photos of the step before
  chain(text,items,ctx,H){ const raw=String(text||''), parts=raw.split(/\s*;\s*|\s*,\s+|\s+(?:and\s+then|then|after\s+that),?\s+/i).filter((q,i,a)=>q.trim()||i===a.length-1), Ps=parts.map((q,i)=>H.parse(i<parts.length-1?q+' ':q,ctx)), last=Ps[Ps.length-1];
    const done=Ps.map((P,i)=>i<Ps.length-1||!P.toks.some(t=>t.t==='unknown'&&t.live)?P.st:Object.assign({},P.st,{unknown:P.st.unknown.slice(0,-1)})), plan=EDIT.fold(done,items,ctx,H); // a word still being typed is not yet a word it can't read
    const say=st=>st.scope.filter(c=>c.k!=='ed').concat(st.scope.filter(c=>c.k==='ed')).map(H.chipText).join(' · ')||'…'; // who, then what
    return {parts,Ps,st:last.st,plan,skipped:[],steps:parts.map((q,i)=>({q,st:Ps[i].st,say:say(Ps[i].st),n:plan.ok&&plan.ns?plan.ns[i]:null})),segs:Ps.map(P=>({st:P.st,plan}))}; },
  glimpse(st,items,ctx){ const A=st.scope.filter(c=>c.k==='ed').map(c=>c.v), out=[]; if(A.some(a=>a.t==='region')) out.push('a region is the mask the Mac finds in each photo, by role');
    if(A.some(a=>a.t==='set'&&a.to==null&&a.by==null)) out.push('a bit, a lot or a number after the word sets how far'); if(A.some(a=>a.t==='same')) out.push('same = every change said before it, on these photos');
    if(A.length) out.push('one step: ⌘Z puts every look back'); return out.join(' · '); }
};

// ---- Export (stills' Save, Skim's Export): the same line over a step that writes files ---------------------------------
// The phrase says which items, where, and how; the plan sets the step's own controls and nothing else. It never starts a write
// (the step's own button does), never names a place the step does not already list as one it may save into, and never moves,
// deletes or clears anything: words for those are read and refused. One surface for both steps; what a step has comes in ctx:
//   at ('Save'), unit ('photo' | 'clip'), go ('⌘⏎'), scope ('picks' | 'maybes' | 'all': what is set now),
//   scopes [{v, t, n}] (the step's own choices, its label and its own count for each),
//   dest ({to:'ask' | 'raw' | 'default'} or {path, name}: where it saves now), can {ask, raw, def} (which of those the step has),
//   places [{name, path}] (folders the step lists and may save into), denied [{name, why}] (listed, but not to save into),
//   opts [{key, t, v, vals?, needs?, off?, fixed?, kind?}] (each control the step shows now; off / fixed: why it can't be changed; kind: one of what is written, for "only").
// ops: scope (v), dest (to | path, name), option (key, v); and two that do (2026-12-02, the ask line drives Export): go (the step's
// own save, run now through the page's worker: "now", "go", "run"; only when ctx.can.go) and free (the step's clean-up of
// Lumina's own working files after a save, "free", "clean up"; only when ctx.can.free). undo: the setting ops with what was
// set before; go and free have none (nothing written is undone by the line). ctx.alias {rate:'xmp'} lets a step name one of its
// options by a word of the other's. "only": sidecars only / jpegs only / raws only is that kind on and the other kinds off.
const EX_OPT={jpg:'JPEGs',jpgPx:'JPEG size',raw:'RAW copies',xmp:'Sidecars',rate:'Ratings',scenes:'Scenes as keywords',sorted:'Sorted timeline',lut:'Camera LUT',looks:'Looks',openFc:'Open in Final Cut',kw:'Maybe keyword'};
const exNorm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const exVal=v=>v===true?'on':v===false?'off':v==='full'?'full size':typeof v==='number'?v+' px':v===''?'none':'“'+v+'”';
const exDest=d=>!d?'not set':d.to==='ask'?'asks where each time':d.to==='raw'?'next to each RAW':d.to==='default'?'the Save to folder':'→ '+d.name;
const EXPORT={
  one:true, // every word is a setting of one step: "picks, then jpeg" is one statement, never steps
  words:{
    stop:PICK.stop.filter(w=>!['now','go','run','start','free','clear','clean'].includes(w)).concat(['save','saved','export','exported','write','written','send','as','into','onto','also','plus','include','including','included','add','turn','switch','set','make','want','use','goes',
      'photos','photo','pictures','pics','shots','images','frames','stills','clips','clip','videos','video','footage','file','folder','drive','my','this','then','after','just','only','too','be','should','get','gets','their','every','them','it','there','here','ones','both']),
    not:['not','no','without','except','minus','but','isn\'t','isnt','aren\'t','arent','never','skip'],
    scope:[
      {k:'set',v:'picks',w:['picks','pick','kept','keeps','keepers','keeper','keep','selected','selects']},
      {k:'set',v:'maybes',w:['maybes','maybe']},
      {k:'set',v:'all',w:['everything','all','every photo','every clip','whole shoot','the lot']},
      {k:'dest',v:'raw',w:['next to each raw','next to the raws','next to the raw','next to raws','beside each raw','beside the raws','with the raws']},
      {k:'dest',v:'ask',w:['ask each time','ask every time','ask where','ask me where','ask me','ask']},
      {k:'dest',v:'default',w:['the save to folder','save to folder','default folder','usual folder','usual place']},
      {k:'opt',v:'jpg',w:['jpeg','jpegs','jpg','jpgs','finished jpegs','finished photos','finished','rendered','with edits','edits']},
      {k:'opt',v:'raw',w:['raw copies','raw copy','copies of the raws','copy the raws','raws','raw','raw files','originals']},
      {k:'opt',v:'xmp',w:['sidecars','sidecar','xmp','xmps','rating files','rating file']},
      {k:'optOnly',v:'xmp',w:['ratings only','sidecars only','xmp only','rating files only','just ratings','just sidecars','only sidecars','only ratings','only the sidecars']},
      {k:'optOnly',v:'jpg',w:['jpegs only','jpeg only','just jpegs','just the jpegs','only jpegs','only the jpegs']},
      {k:'optOnly',v:'raw',w:['raws only','raw only','raw copies only','just raws','just the raws','only raws','only the raws']},
      // the two that do: the step's own save, now, and its clean-up after one (each only where the step says it can)
      {k:'go',v:true,w:['now','go','run','start','do it','go ahead','write them','save them','export them','right away']},
      {k:'free',v:true,w:['free','free up','clean up','cleanup','clean','clear','free memory','free the memory','clear memory','clear working memory','working memory','free working files','clear working files','free the working files','clear the cache','clear cache','free space','free disk space']},
      {k:'px',v:'full',w:['full size','full res','full resolution','fullsize','original size']},
      {k:'opt',v:'rate',w:['ratings','rating','favorites','favourites','rated']},
      {k:'opt',v:'scenes',w:['scenes','scene keywords','scenes as keywords','scene']},
      {k:'opt',v:'sorted',w:['sorted timeline','timeline','project','sorted']},
      {k:'opt',v:'lut',w:['lut','camera lut','luts']},
      {k:'opt',v:'looks',w:['looks','look','grades','grade']},
      {k:'opt',v:'openFc',w:['open in final cut','open final cut','final cut','open in fcp','fcp']},
      {k:'kw',v:'',w:['no keyword','without a keyword','no tag','untagged']},
      // read, and refused: the line fills the step in and does nothing else
      {k:'never',v:'move',w:['trash','to trash','to the trash','move','moving','delete','deleting','remove','erase','empty','empty the trash','close','close the shoot','put back']},
      // which items, finer than the step's own choices: read so the line can say the step does not narrow
      {k:'only',v:'cuts',w:['cuts','cut','rejected','rejects','undecided','unmarked']}
    ].concat(PICK.scope.filter(e=>['is','focus','hi','sky','expo','eyes','has','part'].includes(e.k)),
      SKIM.words.scope.filter(e=>['motion','crush','bump','res','gamma','rate'].includes(e.k))),
    verb:[], says:[], scene:{}, group:{}, arr:[], orderBy:{},
    noop:PICK.noop.filter(w=>w!=='stuff').concat(['row by row','one by one']) /* Pick reads these as a view (one at a time); here they stay ways of saying it */
  },
  qk:[],
  say:{set:{picks:'picks',maybes:'picks + maybes',all:'everything'},opt:EX_OPT,only:{cuts:'cuts'},never:{move:'move / delete'},go:{true:'now'},free:{true:'free working files'}},
  chip:c=>c.k==='optOnly'?EX_OPT[c.v]+' only':c.k==='go'?'now':c.k==='free'?'free working files':c.k==='px'?exVal(c.v):c.k==='kw'?(c.v?'tagged “'+c.v+'”':'no keyword'):c.k==='dest'?(['ask','raw','default'].includes(c.v)?exDest({to:c.v}):'→ '+c.v):c.k==='nodest'?'to '+c.v:c.k==='flip'?'off':
    ['set','opt','only','never','go','free'].includes(c.k)?null:(()=>{ const e=EXPORT.words.scope.find(e=>e.k===c.k&&e.v===c.v); return e?e.w[0]:null; })(),
  word:c=>c.k==='px'&&typeof c.v==='number'?c.v+' px':c.k==='kw'&&c.v?'tagged '+c.v:c.k==='dest'&&!['ask','raw','default'].includes(c.v)?'to '+String(c.v).toLowerCase():c.k==='nodest'?'to '+c.v:c.k==='flip'?'off':null,
  // a place the step lists (to the T7, into Finals, or its whole name alone), a JPEG size (3000 px), a keyword (tagged alt), a switch said after its name (lut off)
  read(words,i,ctx){ const w=words[i], P=(ctx&&ctx.places)||[], D=(ctx&&ctx.denied)||[], own=x=>EXPORT._own.has(x)||EXPORT.words.stop.includes(x)||/^\d/.test(x)||/^day\d*$/.test(x);
    const strong=w==='to'||w==='into'||w==='onto', prep=strong||w==='in'||w==='on'||w==='at'; let k=prep?i+1:i;
    if(prep) for(let j=0;j<2&&['the','my','a','our','folder','drive','disk'].includes(words[k]);j++) k++;
    const whole=L=>{ for(const n of [4,3,2,1]){ if(k+n>words.length) continue; const s=exNorm(words.slice(k,k+n).join('')), x=s&&L.find(p=>exNorm(p.name)===s); if(x) return {x,n:n+(['folder','drive','disk'].includes(words[k+n])?1:0)}; } return null; };
    if(k<words.length&&(prep||!own(words[k]))){ const a=whole(P); if(a) return {tok:{t:'scope',k:'dest',v:a.x.name,say:'to '+a.x.name.toLowerCase()},len:k-i+a.n};
      const d=whole(D); if(d) return {tok:{t:'scope',k:'nodest',v:d.x.name,say:'to '+d.x.name.toLowerCase()},len:k-i+d.n}; }
    if(strong&&k<words.length&&!own(words[k])){ const s=exNorm(words[k]), part=L=>s.length>=2?L.filter(p=>exNorm(p.name).includes(s)):[], a=part(P), d=part(D);
      if(a.length===1) return {tok:{t:'scope',k:'dest',v:a[0].name,say:'to '+a[0].name.toLowerCase()},len:k-i+1};
      return {tok:{t:'scope',k:'nodest',v:!a.length&&d.length===1?d[0].name:words[k],say:'to '+words[k]},len:k-i+1}; }
    const m=/^(\d{3,5})(px)?$/.exec(w); if(m&&(m[2]||+m[1]>=500)) return {tok:{t:'scope',k:'px',v:+m[1],say:m[1]+' px'},len:!m[2]&&/^(px|pixels?)$/.test(words[i+1]||'')?2:1};
    if((w==='tagged'||w==='keyword'||w==='keyworded'||w==='tag')&&i+1<words.length&&!own(words[i+1])) return {tok:{t:'scope',k:'kw',v:words[i+1],say:'tagged '+words[i+1]},len:2};
    if(w==='off') return {tok:{t:'scope',k:'flip',v:'off@'+i,say:'off'},len:1};
    return null; },
  plan(st,items,ctx,H){
    const no=(why,done)=>Object.assign({ok:false,why,ops:[],undo:[],n:0,report:''},done?{done:true}:{}), at=ctx.at||'Export', unit=ctx.unit||'item', many=k=>k+' '+unit+(k===1?'':'s');
    const SC=ctx.scopes||[], O=ctx.opts||[], can=ctx.can||{}, P=ctx.places||[], takes=SC.map(s=>s.t).join(' or ')||'what it shows', bare=c=>H.chipText(Object.assign({},c,{not:false,or:false}));
    if(st.unknown.length) return no('"'+st.unknown[0]+'" is not a word it knows');
    if(st.verb&&st.verb.k!=='show') return no('that picks '+unit+'s, and '+at+' only writes what is picked: say '+takes+', a place, an option');
    const A=st.arr||{}; if(Object.keys(A).length) return no(at+' takes '+takes+', nothing between'+(A.edge?': not the '+A.edge.end+' '+A.edge.n:''));
    if(!st.scope.length) return no('');
    const pos=[],neg=[],want={}, AL=ctx.alias||{}, al=k=>AL[k]||k; let dest=null,last=null,pend=false,prevNot=false,go=false,free=false;
    for(const c of st.scope){ const not=c.or?prevNot:!!c.not; prevNot=not;
      if(c.k==='never') return no('the line only fills '+at+' in: it never moves, deletes or clears anything. That is yours to press');
      if(c.k==='nodest'){ const d=(ctx.denied||[]).find(x=>exNorm(x.name)===exNorm(c.v));
        return no((d?(d.why||at+' can’t save into '+d.name):'“'+c.v+'” is not a place '+at+' lists'+(P.length?' ('+P.map(p=>p.name).join(', ')+')':''))+'. The line never picks a new place: '+at+'’s own button does'); }
      if(c.k==='set'){ (not?neg:pos).push(c.v); last=null; }
      else if(c.k==='dest'){ if(not) return no('say where it goes, not where it does not'); dest=c.v; last=null; }
      else if(c.k==='flip'){ if(last&&!last.flip){ want[last.key]=false; last.flip=true; } else pend=true; }
      else if(c.k==='opt'){ let on=!not; if(pend){ on=false; pend=false; } want[al(c.v)]=on; last={key:al(c.v),flip:!on}; }
      else if(c.k==='optOnly'){ if(not) return no('say which kind it should be'); const k=al(c.v), KO=O.filter(o=>o.kind), others=KO.length?KO:O.filter(o=>typeof o.v==='boolean'&&!o.fixed&&!o.needs); if(O.some(o=>o.key===k&&!o.fixed)) want[k]=true; for(const o of others) if(o.key!==k) want[o.key]=false; last=null; }
      else if(c.k==='go'){ if(not) return no('say it when it should run'); go=true; last=null; }
      else if(c.k==='free'){ if(not) return no('the line frees working files only when asked to'); free=true; last=null; }
      else if(c.k==='px'||c.k==='kw'){ if(not) return no('say the '+(c.k==='px'?'size':'keyword')+' it should have'); want[c.k==='px'?'jpgPx':'kw']=c.v; last=null; }
      else return no('“'+bare(c)+'” narrows which '+unit+'s, and '+at+' takes '+takes+', nothing between'); }
    if(pend) return no('off what? say the option first: '+((O.find(o=>typeof o.v==='boolean'&&!o.fixed)||{t:'the option'}).t.toLowerCase())+' off');
    // which items: the widest said, of the step's own choices
    let sc=null; if(neg.includes('picks')) return no(at+' always takes the picks');
    if(pos.includes('all')){ if(neg.length) return no('Everything is every '+unit+': '+at+' can’t leave some out'); sc='all'; } else if(pos.includes('maybes')&&!neg.includes('maybes')) sc='maybes'; else if(pos.length||neg.length) sc='picks';
    if(sc&&!SC.some(s=>s.v===sc)) return no(at+' takes '+takes+(sc==='maybes'&&SC.some(s=>s.v==='all')?': the maybes go with '+SC.find(s=>s.v==='all').t:''));
    // where: one of the step's own ways, or a place it lists by name
    let D=null; if(dest!=null){ if(dest==='ask'||dest==='raw'||dest==='default'){ if(!can[dest==='default'?'def':dest]) return no(at+' has no “'+exDest({to:dest})+'”'); D={to:dest}; }
      else { const M=P.filter(p=>exNorm(p.name)===exNorm(dest)); if(!M.length) return no('“'+dest+'” is not a place '+at+' lists. The line never picks a new place: '+at+'’s own button does');
        if(M.length>1) return no('two places are called '+M[0].name+': '+M.map(p=>p.path).join(' and ')+'. Pick it with '+at+'’s own button'); D={path:M[0].path,name:M[0].name}; } }
    // how: each option against the control the step shows now
    for(const key of Object.keys(want)){ const o=O.find(x=>x.key===key), v=want[key], t=o?o.t:EX_OPT[key]||key;
      if(!o) return no(t+' is not an option on '+at+(ctx.absent&&ctx.absent[key]?': '+ctx.absent[key]:''));
      if(o.off) return no(o.off); if(o.fixed&&v!==o.v) return no(o.fixed);
      if(typeof o.v==='boolean'&&typeof v!=='boolean') return no(t+' is on or off');
      if(o.vals&&!o.vals.includes(v)) return no(t+' is '+o.vals.map(exVal).join(', ').replace(/, ([^,]+)$/,' or $1'));
      if(o.needs&&v!==false){ const q=O.find(x=>x.key===o.needs); if(want[o.needs]===false) return no(t+' needs '+(q?q.t:o.needs)+' on'); if(q&&q.v===false&&want[o.needs]==null){ if(q.off) return no(q.off); want[o.needs]=true; } } }
    const ops=[],undo=[],rep=[];
    if(sc){ const s=SC.find(x=>x.v===sc); rep.push(s.t+' · '+many(s.n)); if(sc!==ctx.scope){ ops.push({op:'scope',v:sc}); undo.push({op:'scope',v:ctx.scope}); } }
    if(D){ rep.push(exDest(D)); const d0=ctx.dest||null; if(!d0||(D.to?d0.to!==D.to:d0.path!==D.path)){ ops.push(Object.assign({op:'dest'},D)); if(d0) undo.push(Object.assign({op:'dest'},d0)); } }
    for(const o of O) if(o.key in want){ const v=want[o.key]; rep.push(o.t+' '+exVal(v)); if(v!==o.v&&!o.fixed){ ops.push({op:'option',key:o.key,v}); undo.push({op:'option',key:o.key,v:o.v}); } }
    const now=SC.find(x=>x.v===(sc||ctx.scope)), n=now?now.n:0;
    // the two that do, after the settings: the save now (the page's worker runs it, the step's own guard first), then the clean-up
    if(go){ if(!can.go) return no(ctx.goWhy||at+' can’t run now'); if(!n) return no('0 '+unit+'s to save: nothing to run'); ops.push({op:'go'}); rep.push('saves now'); }
    if(free){ if(!can.free) return no(ctx.freeWhy||'nothing to free yet: a save first'); ops.push({op:'free'}); rep.push('frees working files'); }
    if(!ops.length) return no('already set: '+rep.join(' · '),true);
    return {ok:true,why:'',ops,undo,n,report:rep.join(' · ')}; },
  // what would change, each as from → to, and that nothing is written
  glimpse(st,items,ctx,H){ const p=EXPORT.plan(st,items,ctx,H), at=ctx.at||'Export'; if(!p.ok) return p.done?p.why:'';
    const T=v=>((ctx.scopes||[]).find(s=>s.v===v)||{t:v}).t, was=o=>p.undo.find(u=>u.op===o.op&&u.key===o.key);
    const does=p.ops.some(o=>o.op==='go'||o.op==='free');
    return p.ops.map(o=>{ const u=was(o); return o.op==='go'?'then saves now (the worker runs it)':o.op==='free'?'then frees Lumina’s working files':o.op==='scope'?T(u.v)+' → '+T(o.v):o.op==='dest'?'Save to: '+exDest(u)+' becomes '+exDest(o):((ctx.opts||[]).find(x=>x.key===o.key)||{t:o.key}).t+': '+exVal(u.v)+' → '+exVal(o.v); })
      .concat(does?[]:['fills '+at+' in and writes nothing: '+(ctx.go||at+'’s own button')+' saves']).join(' · '); }
};
EXPORT._own=new Set(EXPORT.words.scope.flatMap(e=>e.w.map(w=>w.split(' ')[0])).concat(EXPORT.words.not));

// ---- one engine per surface: build(null) is Pick's, build(SKIM) reads the same way over clips --------------------
// ---- attribute words → measured signals (ask-reason, 2026-12-04; was Tools/askplan/signals.mjs, which now re-exports this) ------------
// LuminaAsk.SIG: the signal catalogue and the local word → signal reasoning. "least grainy", "warmest", "widest", "busy", "tilted",
// "iso above 5000", "the ones I'd regret deleting": a band of the shoot, an order, a count, combined; never "none". parse() hands it the
// words the grammar would leave unknown (sigSpans); resolve() runs it; plan() orders through LuminaAsk.rank('sig:…').
const SIG=(function(){
// The signal catalogue and the local word → signal reasoning (P1 ask-reason, 2026-12-04).
// An attribute word ("grainy", "dark", "warm", "wide", "busy", "the ones I'd regret deleting") is reasoned onto the per-photo
// numbers that measure it, then combined freely: a filter (a band of the shoot), an order (least / most / -est first), or both.
// Never "none": an empty band falls back to the order, with the reason on the reply line.
//
// Items are the page's askItems() records (the shape at ask-integrate 992ebf6f): iso, exp (s), fnum, fl (mm), flash, lum (0…1),
// sharp (0…1), subSharp, lift (stops), expo, hi, faces, face {a, yaw, smile, eyes}, shut, col {w, h[12]}, tags, text, tall,
// stack, alike, kept, stars, seen, date, people. Optional, when the Mac's raw numbers are passed through: detail, streak, tilt.
// Pure: no DOM, no I/O. Ported into lumina-ask.js as the Release path (no model); the one-call planner sees CATALOGUE as tools.

const num = v => typeof v === 'number' && isFinite(v);
const hueSum = it => it.col && Array.isArray(it.col.h) ? it.col.h.reduce((a, b) => a + (+b || 0), 0) : null;
const shutterTxt = s => s >= 1 ? (Math.round(s * 10) / 10) + ' s' : '1/' + Math.round(1 / s) + ' s';
const r2 = v => Math.round(v * 100) / 100;

// ---- the catalogue: one row per number the page or the Mac already has ------------------------------------------------
// id: the name programs use · say: words on the reply line · unit · src: where it is read · read(it) → number | null
// fmt(v): one value as the reply line writes it · hi / lo: the words for a high / low value (the reply's "least X first")
// cut: an absolute band where one is fitted or physical ({gt|lt, v, why}); none: the band is the shoot's own top third
const CATALOGUE = {
  grain:   { say: 'grain', unit: 'ISO after lift', src: 'EXIF ISO × 2^lift (lift: Mac lumina.signals; ISO alone until it lands)', hi: 'grainy', lo: 'clean',
             read: it => num(it.iso) ? it.iso * Math.pow(2, Math.max(0, num(it.lift) ? it.lift : 0)) : null,
             fmt: v => 'ISO ' + Math.round(v), cut: { gt: 3200, why: 'past ISO 3200 once lifted' }, by: it => num(it.lift) ? 'by ISO and the lift each needs' : 'by ISO',
             note: 'LookSignalQuery.cleanIso, fitted on the owner\'s 30 lifted frames (P 0.84 / R 0.80). Preview-measured noise was tried: Spearman 0.19 / 0.21 against ISO on shanghai / mehendi (the camera JPEG is noise-reduced), so it is not used' },
  iso:     { say: 'ISO', unit: 'ISO', src: 'EXIF 0x8827 (lumina-core readOne)', hi: 'high ISO', lo: 'low ISO', read: it => num(it.iso) ? it.iso : null, fmt: v => 'ISO ' + Math.round(v) },
  shutter: { say: 'shutter', unit: 's', src: 'EXIF 0x829A', hi: 'slow shutter', lo: 'fast shutter', read: it => num(it.exp) ? it.exp : null, fmt: shutterTxt },
  aperture:{ say: 'aperture', unit: 'f-number', src: 'EXIF 0x829D', hi: 'stopped down', lo: 'wide open', read: it => num(it.fnum) ? it.fnum : null, fmt: v => 'f/' + r2(v) },
  focal:   { say: 'focal length', unit: 'mm', src: 'EXIF 0x920A', hi: 'long', lo: 'wide', read: it => num(it.fl) && it.fl > 0 ? it.fl : null, fmt: v => Math.round(v) + ' mm' },
  shake:   { say: 'shake risk', unit: 'shutter × mm', src: 'EXIF exp × fl (lumina-core: shake when exp > 2/fl)', hi: 'shaky', lo: 'steady',
             read: it => num(it.exp) && num(it.fl) && it.fl > 0 ? it.exp * it.fl : null, fmt: v => '×' + r2(v) + ' of 1/focal', cut: { gt: 2, why: 'slower than 2/focal' } },
  light:   { say: 'brightness', unit: '0…1 mean luma', src: 'page measure (lumina-core, 360 px)', hi: 'bright', lo: 'dark', read: it => num(it.lum) ? it.lum : null, fmt: v => Math.round(v * 100) + ' %' },
  lift:    { say: 'lift', unit: 'stops', src: 'Mac lumina.signals (LookSignals.lift)', hi: 'underexposed', lo: 'well exposed', read: it => num(it.lift) ? it.lift : null, fmt: v => (v >= 0 ? '+' : '') + v.toFixed(1) + ' EV', cut: { gt: 0.5, why: 'wants half a stop or more' } },
  sharp:   { say: 'focus', unit: '0…1', src: 'Mac subject sharpness (subSharp), else the page\'s Laplacian', hi: 'sharp', lo: 'soft', read: it => num(it.subSharp) ? it.subSharp : num(it.sharp) ? it.sharp : null, fmt: v => 'focus ' + Math.round(v * 100) },
  motion:  { say: 'streak', unit: '0…1', src: 'Mac frame.streak (one-directional detail), else shake', hi: 'motion blur', lo: 'still',
             read: it => num(it.streak) ? it.streak : num(it.exp) && num(it.fl) && it.fl > 0 ? Math.min(1, it.exp * it.fl / 4) : null, fmt: v => 'streak ' + Math.round(v * 100) },
  warm:    { say: 'warmth', unit: '−1…1 red − blue', src: 'page measure col.w', hi: 'warm', lo: 'cool', read: it => it.col && num(it.col.w) ? it.col.w : null, fmt: v => (v >= 0 ? '+' : '') + Math.round(v * 100) },
  colour:  { say: 'colour', unit: 'share of coloured pixels', src: 'page measure col.h (12 hue bins)', hi: 'colourful', lo: 'muted', read: hueSum, fmt: v => Math.round(v * 100) + ' % coloured' },
  faces:   { say: 'people', unit: 'faces', src: 'Mac Vision (lumina.tags faces)', hi: 'crowded', lo: 'empty', read: it => num(it.faces) ? it.faces : null, fmt: v => v + (v === 1 ? ' face' : ' faces') },
  close:   { say: 'face size', unit: 'share of frame', src: 'Mac eyes pass face.a (SetsFaces), else focal length', hi: 'close-up', lo: 'wide shot',
             read: it => it.face && num(it.face.a) ? it.face.a : null, fmt: v => 'face ' + Math.round(v * 100) + ' %', proxy: 'focal' },
  smile:   { say: 'smile', unit: '0…1', src: 'Mac eyes pass face.smile', hi: 'smiling', lo: 'serious', read: it => it.face && num(it.face.smile) ? it.face.smile : null, fmt: v => 'smile ' + Math.round(v * 100) },
  contact: { say: 'eye contact', unit: '−|yaw| degrees', src: 'Mac eyes pass face.yaw', hi: 'looking at the camera', lo: 'looking away', read: it => it.face && num(it.face.yaw) ? -Math.abs(it.face.yaw) : null, fmt: v => Math.round(-v) + '° off camera' },
  eyes:    { say: 'eyes', unit: '0…0.4 openness', src: 'Mac eyes pass face.eyes / judge shut', hi: 'eyes open', lo: 'eyes shut', read: it => it.face && num(it.face.eyes) ? it.face.eyes : it.shut === true ? 0 : it.shut === false ? 0.3 : null, fmt: v => 'eyes ' + r2(v), cut: { lt: 0.15, why: 'less open eye under 0.15' } },
  busy:    { say: 'clutter', unit: 'edge share, else things', src: 'ask-see clutter (edge share at 512 px; busy ≥ 0.75, calm < 0.35: 18/20 held out), else Mac frame.detail; colour stands in, said', hi: 'busy', lo: 'calm', proxy: 'colour', cut: { hi: 0.75, lo: 0.35, why: ['clutter 0.75 or more', 'clutter under 0.35'] },
             read: it => num(it.clutter) ? it.clutter : num(it.detail) ? it.detail : null, fmt: v => Math.round(v * 100) + ' % clutter' },
  tilt:    { say: 'tilt', unit: 'degrees off level', src: 'ask-see LuminaMeasure (page, every build): straight lines on the preview; null = none to read', hi: 'tilted', lo: 'level', read: it => num(it.tilt) ? Math.abs(it.tilt) : null, fmt: v => (Math.round(v * 10) / 10) + '°', cut: { gt: 2, why: '2° or more off level' } },
  time:    { say: 'time', unit: 'ms', src: 'EXIF DateTimeOriginal', hi: 'late', lo: 'early', read: it => num(it.date) ? it.date : null,
             fmt: v => { const d = new Date(v); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); } },
  twins:   { say: 'retakes', unit: 'frames in its stack', src: 'page stacks (bursts) + lumina.near alike', hi: 'retaken', lo: 'one-off', read: null, fmt: v => v + (v === 1 ? ' frame' : ' frames') },
  worth:   { say: 'worth', unit: '0…1', src: 'composite: focus, eyes, highlights, best of its stack, kept/stars', hi: 'worth keeping', lo: 'safe to delete', read: null, fmt: v => 'worth ' + Math.round(v * 100) },
  // tags are one signal among many: the best Vision label / SigLIP score for the phrase, with its confidence; read only for content asks
  tags:    { say: 'content', unit: 'match score 0…1', src: 'Vision labels (lumina.tags) + SigLIP (lumina.match): one signal, with confidence', hi: 'shows it', lo: 'does not', read: null, fmt: v => 'match ' + r2(v) },
  stars:   { say: 'stars', unit: '0…5', src: 'page state.stars', hi: 'starred', lo: 'unstarred', read: it => num(it.stars) ? it.stars : 0, fmt: v => v + '★' }
};
// what the reply says a word was read by (the assumption), when it is not plain from the word
const BY = { grain: null, iso: 'by ISO', shutter: 'by shutter', aperture: 'by aperture', focal: 'by focal length', shake: 'by shutter × focal length', light: 'by brightness', lift: 'by the lift each needs',
  sharp: 'by focus', motion: 'by streak', warm: 'by warmth', colour: 'by colour', faces: 'by faces', close: 'by face size', smile: 'by smile', contact: 'by eye contact', eyes: 'by eyes',
  busy: 'by clutter', tilt: 'by tilt', time: 'by time', twins: 'by retakes', worth: 'by focus, flaws and best of its stack', stars: 'by stars', tags: 'by what the photo shows' };
const byOf = (sig, items, R) => { if (sig === 'grain' && R && R.grainBy === 'noise') return 'by measured noise'; const c = CATALOGUE[sig]; if (c && c.by) { const f = items.find(it => c.read && c.read(it) != null); return c.by(f || {}); } return BY[sig] || ''; };

// signals nobody measures yet (ask-see adds tilt, clutter, noise; a vision check for content): what each would need
const MISSING = [
  { sig: 'tilt', words: 'tilted, crooked, level', want: 'horizon angle, signed degrees (Vision VNDetectHorizonRequest)', owner: 'ask-see', field: 'tilt' },
  { sig: 'busy', words: 'busy, cluttered, calm, minimal', want: 'clutter 0…1: edge density + saliency spread', owner: 'ask-see', field: 'clutter' },
  { sig: 'grain', words: 'grainy (measured)', want: 'measured noise 0…1 beside ISO; preview high-pass tried: Spearman 0.19/0.21 vs ISO', owner: 'ask-see', field: 'noise' },
  { sig: 'text', words: '"the hotel sign", "the menu"', want: 'text boxes with their words + the object they sit on (sign, menu, shirt)', owner: 'ask-see', field: 'regions' },
  { sig: 'worth', words: '"the ones I\'d regret deleting"', want: 'uniqueness among near-alike frames (lumina.near) + the owner\'s keep history per kind of frame', owner: 'open', field: 'worth' },
  { sig: 'motion', words: 'motion blur, streaky', want: 'the Mac\'s frame.streak passed through askItems (measured, dropped today)', owner: 'ask-reason (askItems line)', field: 'streak' },
  { sig: 'framing', words: 'centred, rule of thirds, off-centre', want: 'subject box position', owner: 'open', field: 'subjectBox' }
];

// shoot-relative signals: the read needs the whole set (stack sizes, best of stack)
function readers(items) {
  const R = {}; for (const k in CATALOGUE) if (CATALOGUE[k].read) R[k] = CATALOGUE[k].read;
  const groupOf = it => it.alike != null ? 'a' + it.alike : it.stack != null ? 's' + it.stack : null, size = new Map();
  for (const it of items) { const g = groupOf(it); if (g) size.set(g, (size.get(g) || 0) + 1); }
  R.twins = it => { const g = groupOf(it); return g ? size.get(g) : 1; };
  const noisy = items.filter(it => num(it.noise)).length; R.grainBy = noisy >= Math.max(3, items.length / 3) ? 'noise' : 'iso';
  if (R.grainBy === 'noise') R.grain = it => num(it.noise) ? it.noise : null;
  const best = new Map(); for (const it of items) { const g = groupOf(it), s = R.sharp(it); if (!g || s == null) continue; const b = best.get(g); if (!b || s > b.s) best.set(g, { id: it.id, s }); }
  R.worth = it => { const s = R.sharp(it); if (s == null) return null; let v = 0.5 * s;
    if (it.shut === true || it.focus === 'behind' || it.hi === 'gone') v *= 0.3;
    const g = groupOf(it); v += !g || (best.get(g) || {}).id === it.id ? 0.25 : 0; // the one you'd lose: no better twin
    if (num(it.faces) && it.faces > 0) v += 0.1; if (it.kept) v += 0.1; if (num(it.stars)) v += 0.05 * it.stars;
    return Math.min(1, v); };
  return R;
}

// ---- the words: attribute → (signal, direction) -------------------------------------------------------------------------
// dir +1: the word means a high value. Forms: the bare word (a band), comparatives and superlatives (an order). Longest first.
const A = (sig, dir, words, opt) => ({ sig, dir, words, ...(opt || {}) });
const ATTR = [
  A('grain', 1, ['grainy', 'grain', 'grainier', 'grainiest', 'noisy', 'noise', 'noisier', 'noisiest', 'speckly', 'speckled', 'mushy', 'high iso', 'high-iso', 'iso noise', 'gritty']),
  A('grain', -1, ['clean', 'cleaner', 'cleanest', 'noise free', 'noise-free', 'noiseless', 'least noise', 'smooth', 'smoothest', 'low iso', 'low-iso', 'base iso']),
  A('shutter', -1, ['fast shutter', 'fastest shutter', 'faster shutter', 'frozen', 'freeze', 'fastest', 'quickest shutter']),
  A('shutter', 1, ['slow shutter', 'slowest shutter', 'slower shutter', 'long exposure', 'long exposures', 'longest exposure', 'slowest', 'drag the shutter']),
  A('aperture', -1, ['wide open', 'shallow', 'shallowest', 'shallow depth', 'shallow dof', 'bokeh', 'blurry background', 'creamy background', 'fast aperture', 'brightest aperture']),
  A('aperture', 1, ['stopped down', 'deep focus', 'deep depth', 'everything sharp front to back', 'narrow aperture']),
  A('focal', -1, ['wide angle', 'wide-angle', 'wide shots', 'wide shot', 'wides', 'widest', 'wider', 'ultra wide', 'establishing']),
  A('focal', 1, ['telephoto', 'tele', 'long lens', 'zoomed in', 'zoomed', 'most zoomed', 'longest lens', 'compressed']),
  A('shake', 1, ['shaky', 'shake', 'camera shake', 'handheld blur', 'jittery', 'wobbly']),
  A('motion', 1, ['motion blur', 'motion', 'movement', 'moving', 'streaky', 'streaks', 'panning', 'blurred motion']),
  A('motion', -1, ['still', 'stillest', 'frozen motion']),
  A('light', -1, ['dark', 'darker', 'darkest', 'dim', 'dimmer', 'dimmest', 'low light', 'low-light', 'moody', 'shadowy', 'murky', 'night time']),
  A('light', 1, ['light ones', 'light photos', 'light shots', 'lightest', 'bright', 'brighter', 'brightest', 'well lit', 'well-lit', 'airy', 'light and airy', 'high key', 'high-key', 'sunny']),
  A('lift', 1, ['underexposed', 'under exposed', 'most underexposed', 'needs a lift', 'need a lift', 'needs lifting', 'too dark']),
  A('sharp', 1, ['sharp', 'sharper', 'sharpest', 'crisp', 'crisper', 'crispest', 'in focus', 'tack sharp', 'tack-sharp', 'focused', 'detailed']),
  A('sharp', -1, ['soft', 'softer', 'softest', 'blurry', 'blurrier', 'blurriest', 'blurred', 'out of focus', 'fuzzy', 'fuzziest', 'mushiest']),
  A('warm', 1, ['warm', 'warmer', 'warmest', 'golden tones', 'golden toned', 'orangey', 'amber', 'tungsten', 'cozy', 'cosy', 'warm toned', 'warm tones']),
  A('warm', -1, ['cool', 'cooler', 'coolest', 'cold', 'colder', 'coldest', 'blue toned', 'blue tones', 'icy', 'cool toned', 'cool tones']),
  A('colour', 1, ['colourful', 'colorful', 'most colourful', 'most colorful', 'vivid', 'vibrant', 'saturated', 'punchy', 'neon', 'poppy']),
  A('colour', -1, ['muted', 'dull', 'drab', 'desaturated', 'washed out', 'monochrome', 'black and white', 'b&w', 'grey', 'gray', 'colourless', 'colorless']),
  A('faces', 1, ['crowded', 'busiest crowd', 'most people', 'more people', 'groups', 'group shots', 'group shot', 'packed', 'lots of people', 'full of people']),
  A('faces', -1, ['empty', 'emptiest', 'deserted', 'no people', 'fewest people', 'least people', 'nobody', 'unpeopled', 'quiet streets']),
  A('close', 1, ['close-up', 'close-ups', 'close up', 'close ups', 'closeup', 'closeups', 'closest', 'closer', 'tight', 'tighter', 'tightest', 'headshots', 'headshot', 'tight portraits', 'intimate']),
  A('smile', 1, ['smiling', 'smiley', 'smiles', 'happy', 'happiest', 'laughing', 'joyful', 'cheerful']),
  A('smile', -1, ['serious', 'stern', 'unsmiling', 'neutral faces', 'moodiest faces']),
  A('contact', 1, ['looking at the camera', 'looking at camera', 'eye contact', 'at the camera', 'facing the camera', 'facing camera', 'looking at me', 'looking at us']),
  A('contact', -1, ['looking away', 'candid', 'candids', 'not looking', 'looking off', 'profile', 'side on']),
  A('eyes', -1, ['eyes shut', 'eyes closed', 'closed eyes', 'blinking', 'blinks', 'blink', 'mid blink', 'sleepy']),
  A('eyes', 1, ['eyes open', 'open eyes', 'wide eyed', 'wide-eyed']),
  A('busy', 1, ['cluttered composition', 'busy', 'busier', 'busiest', 'cluttered', 'chaotic', 'messy', 'cluttery', 'complex', 'full frame of stuff', 'lots going on', 'hectic']),
  A('busy', -1, ['calm', 'calmer', 'calmest', 'clean composition', 'minimal', 'minimalist', 'simple', 'simplest', 'sparse', 'serene', 'peaceful', 'quiet', 'negative space']),
  A('tilt', 1, ['tilted', 'tilt', 'crooked', 'wonky', 'slanted', 'not level', 'off level', 'dutch angle', 'skewed', 'uneven horizon']),
  A('tilt', -1, ['level', 'straight', 'straightest', 'square', 'level horizon']),
  A('time', -1, ['earliest', 'early', 'first ones', 'oldest']),
  A('time', 1, ['latest', 'late', 'last ones', 'newest', 'most recent']),
  A('twins', 1, ['retakes', 'retaken', 'repeats', 'duplicates', 'dupes', 'near duplicates', 'redundant', 'most retaken']),
  A('twins', -1, ['one-offs', 'one offs', 'unique', 'singles', 'only one', 'one of a kind']),
  A('worth', 1, ['miss if they were gone', 'miss if it were gone', 'if they were gone', 'if it were gone', 'regret deleting', 'would regret deleting', 'i\'d regret deleting', 'id regret deleting', 'would miss', 'i\'d miss', 'must keep', 'can\'t lose', 'cant lose', 'irreplaceable', 'precious', 'worth keeping', 'keepers to be', 'hero shots', 'heroes', 'best ones', 'strongest', 'portfolio']),
  A('worth', -1, ['safe to delete', 'wouldn\'t miss', 'wouldnt miss', 'deletable', 'throwaways', 'throwaway', 'expendable', 'filler', 'weakest', 'worst']),
  A('stars', 1, ['highest rated', 'top rated', 'best rated', 'most stars']),
  // the measures named as nouns ("sort by focal length", "focal under 50", "iso above 5000"): low first unless a cut or a degree says
  A('focal', -1, ['focal length', 'focal', 'mm'], { noun: true }), A('shutter', -1, ['shutter speed', 'shutter'], { noun: true }), A('aperture', -1, ['aperture', 'f-stop', 'f stop', 'fstop', 'f-number'], { noun: true }),
  A('light', -1, ['brightness', 'exposure level', 'exposure', 'exposures'], { noun: true }), A('colour', 1, ['colour', 'color', 'colours', 'colors'], { noun: true }), A('busy', 1, ['clutter', 'complexity'], { noun: true }), A('sharp', 1, ['sharpness', 'how sharp', 'focus', 'detail level'], { noun: true }), A('close', 1, ['how close', 'closeness'], { noun: true }), A('warm', 1, ['warmth', 'white balance', 'wb', 'colour temperature', 'color temperature'], { noun: true }), A('grain', -1, ['noise level', 'grain level'], { noun: true }), A('iso', 1, ['iso'], { noun: true })
];
// a superlative or comparative form reads as an order; a degree word turns it; "first / on top / ranked" read as an order too
const SUPER = /(est|ier|er)$/;
const DEG_LESS = ['least', 'less', 'fewest', 'fewer', 'lowest', 'lower', 'minimum', 'min', 'not very', 'barely', 'hardly'];
const DEG_MORE = ['most', 'more', 'highest', 'higher', 'maximum', 'max', 'very', 'extremely', 'really', 'super'];
const ORDER_W = ['first', 'on top', 'at the top', 'ranked', 'rank', 'rank by', 'sort by', 'order by', 'sorted by', 'ordered by', 'by', 'top to bottom'];
const NOT_W = ['not', 'no', 'non', 'without', 'isn\'t', 'aren\'t', 'never'];
const NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, dozen: 12, twenty: 20 };
// a word table, longest phrase first
const PHR = ATTR.flatMap(a => a.words.map(w => ({ w, a }))).sort((x, y) => y.w.length - x.w.length);
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// no blury: the page's spelling fix owns it (askWords / askSpellQ, owner 2026-12-03 "i still see spell correct")
const TYPO = { lest: 'least', leest: 'least', leat: 'least', lesat: 'least', mots: 'most', mosst: 'most', grainey: 'grainy', grany: 'grainy', graney: 'grainy', noisey: 'noisy', colorfull: 'colorful', colourfull: 'colourful', darkist: 'darkest', brigthest: 'brightest', wram: 'warm', sharpst: 'sharpest', closups: 'close-ups', tiltd: 'tilted' };

// ---- the reasoning: text → steps ------------------------------------------------------------------------------------------
// returns null when no attribute word is in the text (the line's other readers answer), else
// {steps: [{op:'where', sig, dir, cut, not} | {op:'order', sig, dir} | {op:'top', n}], terms: [{sig, dir, word, form}], rest}
function read(text, learned, pick) {
  let t = ' ' + String(text || '').toLowerCase().replace(/[’']/g, '\'').replace(/[^a-z0-9&'\- ]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  for (const k in TYPO) t = t.replace(new RegExp(' ' + esc(k) + ' ', 'g'), ' ' + TYPO[k] + ' ');
  t = t.replace(/ (not|no|isn't|aren't) (too|very|so|that|overly|super) /g, ' not ');
  let terms = []; let rest = t;
  const phr = learned && learned.length ? [...learned.map(l => ({ w: String(l.word).toLowerCase(), a: { sig: l.sig, dir: l.dir }, stem: true })), ...PHR].sort((x, y) => y.w.length - x.w.length) : PHR;
  for (const { w, a, stem } of phr) {
    const b0 = w.replace(/(y|e)$/, ''), base = stem ? esc(w.replace(/(iest|est|ier|er|y|e)$/, '')) + '[a-z]*'
      : / /.test(w) || w.length < 4 || SUPER.test(w) ? esc(w) : '(?:' + esc(w) + '|' + esc(b0) + '(?:er|est|ier|iest|r|st))'; // punchy → punchier, punchiest
    const re = new RegExp('(^| )((?:(?:' + [...DEG_LESS, ...DEG_MORE, ...NOT_W].map(esc).join('|') + ') )?)(' + base + ')(?= )', 'g');
    let m; while ((m = re.exec(rest))) {
      const said = m[3], deg = m[2].trim(), last = said.split(' ').pop(), sup = SUPER.test(last) && !/^(under|over|water|letter|chapter|silver|amber|super|cover)$/.test(last) && last.length > 4 && (!stem || last !== w || /(est|ier)$/.test(last));
      const lessD = DEG_LESS.includes(deg), moreD = DEG_MORE.includes(deg), notD = NOT_W.includes(deg);
      const after = rest.slice(m.index + m[0].length), cm = /^ (?:above|over|more than|greater than|at least|past|>) ?(\d+(?:\.\d+)?)|^ (?:under|below|less than|at most|<) ?(\d+(?:\.\d+)?)/.exec(after);
      const cutN = cm ? { v: +(cm[1] || cm[2]), gt: !!cm[1] } : null;
      terms.push({ noun: !!a.noun, sig: a.sig, dir: cutN ? (cutN.gt ? 1 : -1) : a.dir * (lessD ? -1 : 1), word: said, deg, not: notD, form: cutN ? 'band' : lessD || moreD || sup ? 'order' : 'band', at: m.index, cutN });
      if (cm) rest = rest.slice(0, m.index + m[0].length) + ' '.repeat(cm[0].length) + rest.slice(m.index + m[0].length + cm[0].length);
      rest = rest.slice(0, m.index) + ' ' + ' '.repeat(m[0].length - 1) + rest.slice(m.index + m[0].length);
    }
  }
  // "make them warmer", "a bit brighter": a look move, the grammar's; "the warmer ones", "warmer first" stay here
  const LOOKC = /^(warmer|cooler|colder|brighter|darker|sharper|softer|punchier|flatter|cleaner)$/;
  for (let i = terms.length - 1; i >= 0; i--) { const x = terms[i]; if (LOOKC.test(x.word) && !x.deg && (/ (make|turn|go|bit|little|slightly|tad|push|pull|lot) /.test(t) || !/ (the|ones?|photos?|shots?|first|than|which|are) /.test(t))) terms.splice(i, 1); }
  if (!terms.length) return null;
  terms.sort((x, y) => x.at - y.at);
  for (let i = terms.length - 1; i > 0; i--) { const j = terms.findIndex((x, k) => k < i && x.sig === terms[i].sig && x.dir === -terms[i].dir); if (j >= 0) { terms[j].form = 'order'; terms.splice(i, 1); } } // dark and bright, darkest to brightest: the axis
  if (pick) { terms = terms.filter(pick); if (!terms.length) return null; } // the page's line: only the terms the grammar can't read (sigSpans)
  const ordered = ORDER_W.some(w => new RegExp(' ' + esc(w) + ' ').test(t)) && !/ by (hour|day|scene|camera|lens|time) /.test(t);
  // "the 5 least grainy", "top 3 sharpest", "the least grainy one": a count
  let n = null; const mN = / (?:the |top |best |first )?(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|dozen|twenty) /.exec(' ' + rest.replace(/ {2,}/g, '  ') + ' '); /* a number a cut took is not a count */
  if (mN) n = /\d/.test(mN[1]) ? +mN[1] : NUMW[mN[1]];
  if (n == null && / the (least|most) [a-z\- ]+ (one|photo|shot|frame|pic) /.test(t)) n = 1;
  const steps = [];
  // the last order-form term orders; earlier order-form terms and every band term filter. With "first" every term may order: the first one leads
  const ord = terms.filter(x => x.form === 'order');
  const lead = ord.length ? ord[ord.length - 1] : ordered ? terms[terms.length - 1] : null;
  for (const x of terms) if (x !== lead && !(x.noun && !x.cutN && lead)) steps.push({ op: 'where', sig: x.sig, dir: x.dir * (x.not ? -1 : 1), word: x.word, not: x.not, cutN: x.cutN });
  if (lead) steps.push({ op: 'order', noun: lead.noun, sig: lead.sig, dir: lead.dir * (lead.not ? -1 : 1), word: lead.word, deg: lead.form === 'order' && lead.deg && !lead.not ? lead.deg : '' });
  else { const last = steps[steps.length - 1]; steps.push({ op: 'order', sig: last.sig, dir: last.dir, word: last.word, within: true }); } // a band is shown ordered by its own signal
  if (n != null) steps.push({ op: 'top', n });
  return { steps, terms, rest: rest.trim() };
}

// a band of the shoot for one signal: the absolute cut where one exists, else the top third of the measured values (ties kept)
function band(vals, sig, dir, R) {
  const C = CATALOGUE[sig], cut = sig === 'grain' && R && R.grainBy === 'noise' ? { gt: 0.22, why: 'measured grain 0.22 or more' } : C.cut;
  if (cut && cut.hi != null) return dir > 0 ? { test: v => v >= cut.hi, why: cut.why[0] } : { test: v => v < cut.lo, why: cut.why[1] };
  if (cut) { const hiSide = cut.gt != null; const thr = hiSide ? cut.gt : cut.lt; const inHigh = v => hiSide ? v > thr : v >= thr;
    return { test: v => dir > 0 ? inHigh(v) : !inHigh(v), why: dir > 0 === hiSide ? cut.why : 'not ' + cut.why }; }
  const s = vals.filter(num).sort((a, b) => a - b); if (s.length < 3) return { test: () => true, why: 'too few measured' };
  const q = dir > 0 ? s[Math.floor(s.length * 2 / 3)] : s[Math.ceil(s.length / 3) - 1];
  return { test: v => dir > 0 ? v >= q && v > s[0] : v <= q && v < s[s.length - 1], why: (dir > 0 ? 'top' : 'bottom') + ' third of this shoot' };
}
const NOISEFMT = v => 'grain ' + Math.round(v * 100);
const fmtOf = (sig, R) => sig === 'grain' && R && R.grainBy === 'noise' ? NOISEFMT : CATALOGUE[sig].fmt;
const rangeTxt = (sig, vals, R) => { const s = vals.filter(num).sort((a, b) => a - b); if (!s.length) return ''; const f = fmtOf(sig, R), a = f(s[0]), b = f(s[s.length - 1]);
  if (a === b) return a; const u = a.split(' ')[0]; return a.startsWith(u + ' ') && b.startsWith(u + ' ') && /^[A-Za-z]/.test(u) ? u + ' ' + a.slice(u.length + 1) + '–' + b.slice(u.length + 1) : a + '–' + b; };
const wordFor = (sig, dir) => dir > 0 ? CATALOGUE[sig].hi : CATALOGUE[sig].lo;

// run the steps on a set of items: {ids (in the order shown), lit (the band, when one filtered), reply, steps, missing}
// words with two senses: the question card only when this shoot has real spread on both (coordinator D, 2026-12-04);
// otherwise the sense the shoot supports, said on the reply line ("assumed less noise")
const AMBIG = {
  clean: [{ sig: 'grain', dir: -1, say: 'less noise' }, { sig: 'busy', dir: -1, say: 'less clutter' }],
  cleanest: [{ sig: 'grain', dir: -1, say: 'least noise' }, { sig: 'busy', dir: -1, say: 'least clutter' }],
  soft: [{ sig: 'sharp', dir: -1, say: 'soft focus' }, { sig: 'colour', dir: -1, say: 'soft colours' }],
  quiet: [{ sig: 'busy', dir: -1, say: 'calm composition' }, { sig: 'faces', dir: -1, say: 'few people' }],
  empty: [{ sig: 'faces', dir: -1, say: 'no people' }, { sig: 'busy', dir: -1, say: 'little in the frame' }],
  simple: [{ sig: 'busy', dir: -1, say: 'uncluttered' }, { sig: 'colour', dir: -1, say: 'few colours' }],
  best: [{ sig: 'worth', dir: 1, say: 'best overall' }, { sig: 'sharp', dir: 1, say: 'sharpest' }, { sig: 'grain', dir: -1, say: 'cleanest' }]
};
const spread = (R, sig, items) => { const rd = R[sig]; if (!rd) return false; const v = items.map(rd).filter(num); if (v.length < Math.max(3, items.length / 3)) return false; return Math.max(...v) > Math.min(...v); };
// intent: find / show me → a filter; sort / compare / survey / "which is best" / "what do I have" → a view (sections by the deciding
// signal, order inside, the signal shown on the tiles); both when needed. The view spec is provisional until luminaViews.schema
// (canvas-views) arrives: {sections: {by, cuts, names}, order: {by, dir}, overlay, time}
const VIEW_W = / (sort|sorted|sort (?:them |it )?out|compare|comparing|survey|overview|lay (?:them |it )?out|layout|break (?:them |it )?down|breakdown|split|separate|spread (?:them )?out|grade|which (?:one |ones )?(?:is|are) (?:the )?best|what do i have|how do they compare|grade|tier|tiers|bucket) /;
const FIND_W = / (show|find|only|just|give me|where are|pull up|filter) /;
function intent(text) { const t = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  return VIEW_W.test(t) ? (FIND_W.test(t) ? 'both' : 'view') : 'filter'; }
function viewOf(sig, dir, items, R, text) {
  const C = CATALOGUE[sig], rd = R[sig], v = items.map(rd).filter(num).sort((a, b) => a - b); if (!v.length) return null;
  const cuts = C.cut ? [C.cut.gt != null ? C.cut.gt : C.cut.lt] : [v[Math.floor(v.length / 3)], v[Math.floor(v.length * 2 / 3)]];
  const names = C.cut ? (C.cut.gt != null ? [C.lo, C.hi] : [C.hi, C.lo]) : [C.lo, 'between', C.hi];
  const time = / (over (the )?time|through the day|by time|time split|across the day) /.test(' ' + String(text).toLowerCase() + ' ') ? 'split' : null;
  return { sections: { by: sig, cuts, names: dir > 0 ? names.slice().reverse() : names }, order: { by: sig, dir: dir > 0 ? 'desc' : 'asc' }, overlay: sig, time };
}
// a view as canvas-views' spec v1 (luminaViews.schema at fec4b788; validated and rendered by window.luminaViews): sections of ids by the
// deciding signal, ranked (order 'given'; inside a section the page keeps time rows, the rank decides what survives n / per), unmeasured
// folded last, each photo's own number as its why word, the reply as caption
function viewSpec(v, items, R, reply, onIds) {
  const sig = v.sections.by, C = CATALOGUE[sig], rd = R[sig]; if (!rd) return null; const cuts = v.sections.cuts, asc = v.order.dir === 'asc';
  const bin = x => { let k = 0; while (k < cuts.length && x > cuts[k]) k++; return k; };
  const last = v.sections.names.length - 1, pool = onIds ? onIds.map(id => items.find(it => it.id === id)).filter(Boolean) : items;
  const val = new Map(pool.map(it => [it.id, rd(it)])), ranked = pool.filter(it => val.get(it.id) != null).sort((a, b) => asc ? val.get(a.id) - val.get(b.id) : val.get(b.id) - val.get(a.id));
  // each section's name carries its signal and span ("grainy · ISO 4000–12800"): a section is keyed by its name only
  const S = v.sections.names.map(name => ({ name, ids: [] })); for (const it of ranked) { const k = bin(val.get(it.id)); S[asc ? k : last - k].ids.push(it.id); }
  for (const x of S) if (x.ids.length) x.name = (x.name + ' · ' + rangeTxt(sig, x.ids.map(id => val.get(id)), R)).slice(0, 40);
  const sections = S.filter(x => x.ids.length), none = pool.filter(it => val.get(it.id) == null).map(it => it.id);
  if (none.length) sections.push({ name: 'not measured', ids: none, fold: true });
  const words = {}; for (const it of ranked.slice(0, 2000)) words[it.id] = String(fmtOf(sig, R)(val.get(it.id))).slice(0, 16);   // the why word: this photo's own number
  const spec = { v: 1, layout: 'clusters', sections: sections.slice(0, 8), order: 'given', overlays: ['why', 'count'], words, caption: String(reply).slice(0, 60) };
  if (onIds && onIds.length !== items.length) spec.on = { ids: onIds.slice(0, 2000) };
  return spec;
}
// the views the owner approved to ship first (coordinator 2026-12-04): canvas-views' catalog entries, pinned as they are. Every other
// sort / survey ask falls back to filter + order with its reply line; viewSpec (sections by any signal) stays for later
const SHIP_VIEWS = {
  sharp: { name: 'sharp · soft', spec: { v: 1, layout: 'clusters', group: 'focus', order: 'sharpness', overlays: ['count'] }, say: 'sharp · soft · set aside, by focus' },
  subject: { name: 'people · details · venue', spec: { v: 1, layout: 'clusters', group: 'subject', overlays: ['count'] }, say: 'people · details · venue' }
};
const SUBJECT_W = / (people (?:vs?\.?|versus|and|,|or) (?:the )?details|details (?:vs?\.?|versus|and|,|or) (?:the )?(?:venue|people)|people,? details,? (?:and |& )?(?:the )?venue|by subject|by what(?:'s| is) in (?:them|it)|split (?:by|into) (?:people|subject)) /;
function shipView(text, ids, n) { const t = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9' ,.]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  if (!SUBJECT_W.test(t)) return null; const V = SHIP_VIEWS.subject, spec = { ...V.spec }; if (ids && ids.length !== n) spec.on = { ids: ids.slice(0, 2000) };
  return { intent: 'view', view: V.name, spec, reply: V.say, ids, steps: [], terms: [] }; }
function reason(text, items, learned) {
  { const sv = shipView(text, null, items.length); if (sv) return { ...sv, ids: items.map(it => it.id) }; }
  const R0 = read(text, learned); if (!R0) return null; const R = readers(items);
  for (const tm of R0.terms) { const A = AMBIG[tm.word]; if (!A) continue; const ok = A.filter(a => spread(R, a.sig, items));
    if (ok.length >= 2 && !(intent(text) !== 'filter' && A.some(a => SHIP_VIEWS[a.sig]))) return { ask: { question: '“' + tm.word + '”: ' + ok.slice(0, 3).map(a => a.say).join(' or ') + '?', choices: ok.slice(0, 3).map(a => a.say) }, reply: '“' + tm.word + '”: ' + ok.slice(0, 3).map(a => a.say).join(' or ') + '?', ids: null, steps: [], terms: R0.terms };
    const pick = intent(text) !== 'filter' && A.find(a => SHIP_VIEWS[a.sig]) || ok[0] || A[0]; for (const st of R0.steps) if (st.word === tm.word) { st.sig = pick.sig; st.dir = pick.dir * (tm.not ? -1 : 1) * (tm.dir < 0 && A[0].dir > 0 ? -1 : 1); }
    R0.assumed = (R0.assumed || []).concat('assumed ' + pick.say); }
  const out = run(R0, items); if (R0.assumed) out.reply += ' · ' + R0.assumed.join(' · ');
  const it = intent(text); out.intent = it;
  if (it !== 'filter') { const o = R0.steps.find(s => s.op === 'order');
    if (o && o.sig === 'sharp') { const V = SHIP_VIEWS.sharp, filtered = out.ids.length !== items.length && R0.steps.some(s => s.op === 'where' && !s.empty);
      out.view = V.name; out.reply = V.say + (filtered ? ' · ' + out.ids.length + ' of ' + items.length : '');
      out.spec = { ...V.spec, ...(filtered ? { on: { ids: out.ids.slice(0, 2000) } } : {}) }; }
    out.viewWanted = !out.spec; }  // any other sort: the filter + order already on the canvas, its reply line kept
  if (false) { const o = R0.steps.find(s => s.op === 'order'); const v = o && viewOf(o.sig, o.dir, items, R, text);
    if (v) { out.view = v; out.reply = v.sections.names.join(' · ') + ', ' + (out.via ? out.via.join(', ') + ' (a stand-in)' : byOf(o.sig, items, R) || 'by ' + CATALOGUE[o.sig].say) + (v.time ? ' · time split' : '') + (it === 'both' && out.ids.length !== items.length ? ' · ' + out.ids.length + ' of ' + items.length : '') + (out.range ? ' · ' + out.range : '');
      out.spec = viewSpec(v, items, R, out.reply, it === 'both' || R0.steps.some(s => s.op === 'where' && !s.empty) ? out.ids : null); } }
  return out;
}
// run steps (from read, or from the one-call planner: {steps:[{op:'where'|'order'|'top', sig, dir, n, word?}]}) on the items
function run(R0, items) {
  R0.steps = R0.steps.map(s => ({ ...s, word: s.word || (s.sig && CATALOGUE[s.sig] ? (s.dir > 0 ? CATALOGUE[s.sig].hi : CATALOGUE[s.sig].lo) : '') }));
  const R = readers(items), out = { steps: R0.steps, terms: R0.terms, missing: 0 };
  let set = items.slice(); const said = [];
  const measured = k => R[k] ? items.filter(it => R[k](it) != null).length : 0;
  for (const s of R0.steps) if (s.sig && measured(s.sig) < Math.max(3, items.length / 3) && CATALOGUE[s.sig].proxy && measured(CATALOGUE[s.sig].proxy) >= 3) { s.via = CATALOGUE[s.sig].proxy; out.via = [...new Set((out.via || []).concat('by ' + CATALOGUE[s.via].say))]; s.sig = s.via; }
  for (const s of R0.steps) if (s.sig && !measured(s.sig)) { out.unmeasured = [...new Set((out.unmeasured || []).concat(CATALOGUE[s.sig].say))]; }
  for (const s of R0.steps) {
    if (s.op === 'where') { const rd = R[s.sig]; if (!rd) continue; const vals = set.map(rd), B = s.cutN ? { test: v => s.cutN.gt ? v > s.cutN.v : v < s.cutN.v, why: (s.cutN.gt ? 'over ' : 'under ') + s.cutN.v } : band(vals, s.sig, s.dir, R), next = set.filter((it, i) => vals[i] != null && B.test(vals[i]));
      if (next.length) { said.push((s.not ? 'not ' : '') + s.word + ' (' + B.why + ')'); set = next; }
      else { said.push('none ' + (s.not ? 'not ' : '') + s.word + ' (' + B.why + '), so ordered'); s.empty = true; out.fallback = true; } }
  }
  const ordS = R0.steps.find(s => s.op === 'order'), top = R0.steps.find(s => s.op === 'top');
  if (ordS) { const rd = R[ordS.sig]; if (rd) { const v = new Map(set.map(it => [it.id, rd(it)]));
    out.missing = set.filter(it => v.get(it.id) == null).length;
    set.sort((a, b) => { const x = v.get(a.id), y = v.get(b.id); if (x == null) return y == null ? 0 : 1; if (y == null) return -1; return ordS.dir > 0 ? y - x : x - y; });
    out.range = rangeTxt(ordS.sig, [...v.values()], R); if (ordS.sig === 'grain' && R.grainBy === 'noise') out.range += ' · ' + rangeTxt('iso', set.map(R.iso)); } }
  // with a band that emptied, the order runs over everything: never "none"
  if (out.fallback && ordS && ordS.within) { const rd = R[ordS.sig]; set = items.slice().sort((a, b) => { const x = rd(a), y = rd(b); if (x == null) return 1; if (y == null) return -1; return ordS.dir > 0 ? y - x : x - y; }); out.range = rangeTxt(ordS.sig, items.map(rd), R); }
  if (top) set = set.slice(0, top.n);
  out.ids = set.map(it => it.id);
  // the reply line: what it did · how many · the range it ordered over · what was not measured. Never "none".
  const ordW = ordS ? (ordS.within ? '' : ordS.noun && !ordS.deg ? (ordS.dir > 0 ? CATALOGUE[ordS.sig].hi : CATALOGUE[ordS.sig].lo) + ' first' : (ordS.deg ? ordS.deg + ' ' : '') + ordS.word + ' first') : '';
  out.by = ordS ? byOf(ordS.sig, items, R) : '';
  const cnt = top ? top.n + ' of ' + items.length : set.length !== items.length && !out.fallback ? set.length + ' of ' + items.length : '';
  if (out.unmeasured) { out.reply = out.unmeasured.join(', ') + ' not measured on this shoot yet · as shot'; out.ids = items.map(it => it.id); return out; }
  out.reply = [...said, ordW, ordW && !out.via ? out.by : '', cnt, out.range, out.via ? out.via.join(', ') : '', out.missing ? out.missing + ' not measured yet' : ''].filter(Boolean).join(' · ');
  // for the page's line: a crumb (the words as read), whether the set was narrowed, and the key its order op ranks by (rankOf)
  out.short = [...said.map(x => x.replace(/ \(.*$/, '')), ordW].filter(Boolean).join(' · ') || (ordS ? ordS.word : '');
  out.narrow = R0.steps.some(s => (s.op === 'where' && !s.empty) || s.op === 'top');
  if (ordS && R[ordS.sig]) out.rankBy = 'sig:' + ordS.sig + ':' + ordS.dir + ':' + (ordS.sig === 'grain' ? R.grainBy : '') + (CATALOGUE[ordS.sig].read ? '' : ':' + keepRank((() => { const In = new Set(set); return set.concat(items.filter(it => !In.has(it))).map(it => it.id); })()));
  return out;
}
// the shoot-relative orders (retakes, worth) have no per-photo number: their ranking is kept, newest 64, under a key of its ids
const RANKS = new Map();
function keepRank(ids) { let h = 5381; const s = ids.join(','); for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; const k = 'r' + (h >>> 0).toString(36) + ids.length;
  if (!RANKS.has(k)) { RANKS.set(k, new Map(ids.map((id, i) => [String(id), ids.length - i]))); if (RANKS.size > 64) RANKS.delete(RANKS.keys().next().value); } return k; }
// a photo's place in an order op ranked by 'sig:<signal>:<dir>:<basis>[:<kept ranking>]', highest first (the page's askRankVal → LuminaAsk.rank)
function rankOf(it, by) { const p = String(by).split(':'), sig = p[1], dir = +p[2] || 1;
  if (p[4]) { const M = RANKS.get(p[4]), v = M ? M.get(String(it.id)) : null; return v == null ? null : v; }
  const C = CATALOGUE[sig]; if (!C || !C.read) return null; const v = sig === 'grain' && p[3] === 'noise' ? (num(it.noise) ? it.noise : null) : C.read(it);
  return v == null ? null : dir * v; }
// the line's reading on this shoot (lumina-ask.js): a word with two senses takes the one this shoot supports and says so (the line has
// no question card yet; coordinator D). R0: read()'s result, cloned by the caller
function apply(R0, items) {
  const R = readers(items), text = R0.q || '';
  for (const tm of R0.terms) { const A = AMBIG[tm.word]; if (!A) continue; const ok = A.filter(a => spread(R, a.sig, items));
    const pick = intent(text) !== 'filter' && A.find(a => SHIP_VIEWS[a.sig]) || ok[0] || A[0]; for (const st of R0.steps) if (st.word === tm.word) { st.sig = pick.sig; st.dir = pick.dir * (tm.not ? -1 : 1) * (tm.dir < 0 && A[0].dir > 0 ? -1 : 1); }
    R0.assumed = (R0.assumed || []).concat('assumed ' + pick.say); }
  const out = run(R0, items); if (R0.assumed) out.reply += ' · ' + R0.assumed.join(' · ');
  return out; }

// the state card's SIGNALS block: each signal's range on this shoot (what the one-call planner sees)
function card(items) {
  const R = readers(items), L = [];
  for (const k in CATALOGUE) { const rd = R[k]; if (!rd) continue; const v = items.map(rd).filter(num); if (!v.length) continue;
    L.push(k + ': ' + rangeTxt(k, v) + (v.length < items.length ? ' (' + v.length + '/' + items.length + ')' : '') + ' · ' + CATALOGUE[k].lo + ' ↔ ' + CATALOGUE[k].hi); }
  return 'SIGNALS (name: range on this shoot · low ↔ high word)\n' + L.join('\n');
}
return {AMBIG,ATTR,CATALOGUE,MISSING,SHIP_VIEWS,TYPO,apply,byOf,card,intent,keep:keepRank,rankOf,read,reason,run,shipView,viewSpec};
})();

function build(S){
const WORDS=S?Object.assign({},PICK,S.words):PICK;
const TABLE=new Map();
for(const e of WORDS.scope) for(const w of e.w) TABLE.set(w,{t:'scope',k:e.k,v:e.v,say:e.w[0]});
for(const e of WORDS.verb) for(const w of e.w) TABLE.set(w,Object.assign({t:'verb',k:e.k,key:e.key,dir:e.dir,by:e.by,say:e.w[0]},e.v!==undefined?{v:e.v}:{}));
for(const e of WORDS.arr) for(const w of e.w) TABLE.set(w,{t:'arr',k:e.k,v:e.v,say:e.w[0]});
for(const w of WORDS.noop) TABLE.set(w,{t:'noop'});
const WHO2=new Map(); for(const e of WORDS.scope) if(e.k==='who') for(const w of e.w){ const x=TABLE.get(w); if(x&&x.k==='ppl') WHO2.set(w,{t:'scope',k:e.k,v:e.v,say:e.w[0]}); } // words both the head count and who's who claim ("the couple")
if(!S){ for(const w of PICK.canvasNoop) TABLE.set(w,{t:'noop'}); for(const e of PICK.canvas) for(const w of e.w) TABLE.set(w,{t:'arr',k:e.k,v:e.v,say:e.w[0],cv:true}); } // the canvas's own moves: Pick's line only
const lookOf=(key,dir)=>WORDS.verb.find(e=>e.k==='look'&&e.key===key&&e.dir===dir);
const norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const DAY=864e5, dayStart=ms=>{ const d=new Date(ms); d.setHours(0,0,0,0); return d.getTime(); };

// ---- what the shoot offers: days, cameras, lenses, sources ---------------------------------------
const median=a=>{ const v=a.filter(x=>x!=null&&isFinite(x)).sort((x,y)=>x-y); return v.length?v[(v.length-1)>>1]+(v.length%2?0:(v[v.length>>1]-v[(v.length-1)>>1])/2):null; };
function context(items,extra){
  let first=Infinity,last=-Infinity; for(const it of items) if(it.date){ if(it.date<first) first=it.date; if(it.date>last) last=it.date; }
  const uniq=k=>[...new Set(items.map(i=>i[k]).filter(Boolean))], day0=first===Infinity?null:dayStart(first);
  const dayHas=day0==null?[]:[...new Set(items.filter(i=>i.date).map(i=>Math.round((dayStart(i.date)-day0)/DAY)+1))].sort((a,b)=>a-b);
  return Object.assign({day0,dayHas,days:day0==null?0:Math.round((dayStart(last)-day0)/DAY)+1,bodies:uniq('body'),lenses:uniq('lens'),sources:uniq('src'),tags:[...new Set(items.flatMap(i=>i.tags||[]))].sort(),read:[...new Set(items.flatMap(i=>i.text||[]))],
    hours:[...new Set(items.filter(i=>i.date).map(i=>new Date(i.date).getHours()))].sort((a,b)=>a-b),
    keptRows:new Set(items.filter(i=>i.kept&&i.row!=null).map(i=>i.row)),
    med:{lum:median(items.map(i=>i.lum)),sharp:median(items.map(i=>i.sharp)),date:median(items.map(i=>i.date))},
    sharpAt:0.55,step:1,cursor:null,selection:null,nightDark:clockOff(items)!=null,bodyN:items.reduce((o,i)=>{ if(i.body) o[i.body]=(o[i.body]||0)+1; return o; },{}),dusk:duskOf(items),anyOut:items.some(i=>i.mark==='out'),anyKept:items.some(i=>!!i.kept),ages:typeof items.ages==='boolean'?items.ages:undefined,people:Array.isArray(items.people)?items.people.filter(x=>typeof x==='string'&&x.trim()).map(x=>x.trim()):[]},extra||{}); /* people: the names the photographer gave (who's who), carried on the items the page built */
}
const dayOf=(it,ctx)=>it.date&&ctx.day0!=null?Math.round((dayStart(it.date)-ctx.day0)/DAY)+1:0;

// ---- phrase → tokens → statement -----------------------------------------------------------------
// every single word the line could read here (its own, and this shoot's labels and names), kept per context
const KNOWN=ctx=>{ if(ctx&&ctx._known) return ctx._known; const S=new Set(WORDS.stop); for(const p of vocab(ctx||{},false)) for(const w of String(p).split(/\s+/)) S.add(w); if(ctx) try{ Object.defineProperty(ctx,'_known',{value:S,enumerable:false}); }catch(_){} return S; };
function vocab(ctx,afterBy){
  if(afterBy) return Object.keys(WORDS.group);
  const v=[...TABLE.keys()]; for(let d=1;d<=(ctx.days||0);d++) if(!ctx.dayHas||ctx.dayHas.includes(d)) v.push('day '+d);
  for(const k of ['bodies','lenses','sources','tags','people']) for(const x of ctx[k]||[]) v.push(String(x).toLowerCase());
  return v;
}
const NUMW=['one','two','three','four','five','six','seven','eight','nine','ten'], EDGE={first:'first',earliest:'first',last:'last',latest:'last'};
// comparatives and superlatives by rule, not by list (owner 2026-12-03: "give me the darker photos and rank by darkest first"): a word is cut to its base (-er, -est,
// -ier, -iest, more / most / less / least X) and the base names a measure. A comparative is the photos past the shoot's median on it ("the darker photos": below the
// median brightness); a superlative is an order on it ("darkest first": brightness, lowest first). [measure, the end the word points to]; the order names: lum low =
// 'dark', lum high = 'bright', sharp high = 'sharp', sharp low = 'soft', time late = 'newest', time early = 'time'
const DEG={dark:'dark',dim:'dark',gloomy:'dark',bright:'bright',light:'bright',sharp:'sharp',crisp:'sharp',clear:'sharp',soft:'soft',blurry:'soft',fuzzy:'soft',new:'newest',recent:'newest',late:'newest',old:'time',early:'time'},
  DEGFLIP={dark:'bright',bright:'dark',sharp:'soft',soft:'sharp',newest:'time',time:'newest'};
function degree(w){ w=String(w||''); if(DEG[w]) return {end:DEG[w],form:'base'};
  for(const [suf,form,add] of [['iest','est','y'],['ier','er','y'],['est','est',''],['st','est',''],['er','er',''],['r','er','']]){ if(!w.endsWith(suf)||w.length<suf.length+2) continue;
    let b=w.slice(0,-suf.length)+add; if(!DEG[b]&&/([bdgklmnprt])\1$/.test(b)&&DEG[b.slice(0,-1)]) b=b.slice(0,-1); if(DEG[b]) return {end:DEG[b],form}; }
  return null; }
// a clock time as minutes into the day: 9:30, 930? no; 9, 9am, 9pm, 21:30, 9.30
const clockOf=w=>{ const m=/^(\d{1,2})(?:[:.](\d{2}))?(am|pm)?$/.exec(w||''); if(!m) return null; let h=+m[1]; const mi=+(m[2]||0); if(h>23||mi>59||(!m[2]&&!m[3]&&h>12)) return null; if(m[3]==='pm'&&h<12) h+=12; if(m[3]==='am'&&h===12) h=0; return h*60+mi; };
const hm=n=>Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
function timeSay(v){ if(v[0]>0&&v[1]<1440&&v[1]-v[0]===21) return 'around '+hm(v[0]+10); return v[0]===0?'before '+hm(v[1]):v[1]===1440?'after '+hm(v[0]-1):'between '+hm(v[0])+' and '+hm(v[1]-1); } // after and between hold the minute said
// "3 per row" (zoom to that many columns), "every 20 minutes" / "1 h rows" (time breaks at that gap), the time after "go to" (the rail). Pick only.
const PERW=/^(per|a|each|across|wide|columns?|cols?|to|on|in)$/, UNITW={min:60,mins:60,minute:60,minutes:60,m:60,h:3600,hr:3600,hrs:3600,hour:3600,hours:3600,s:1,sec:1,secs:1,second:1,seconds:1};
const MOVEV=/^(move|moving|put|drag|dragging|place|stick|send)$/; // the verbs a place follows: they say nothing of their own (the place says where)
function canvasAt(words,i,prev){ const w=words[i];
  /* a place with a name, after a move verb (move / put / drag / place): "put these before 14:13", "drag it after DSC01004". Without the verb, "after 14:00" stays a time (photos after 2 pm) */
  if((w==='before'||w==='after')&&words.slice(0,i).some(x=>MOVEV.test(x))){ const x=String(words[i+1]||''), at=clockOf(x), f=/^(?:[a-z_]{0,4})?\d{3,}$/.test(x)?x:null; if(at!=null||f) return {tok:{t:'arr',k:'move',v:Object.assign({kind:w},at!=null?{at}:{file:f}),say:w+' '+(at!=null?hm(at):x.toUpperCase()),cv:true},len:2}; }
  if(prev&&prev.t==='arr'&&prev.k==='goto'&&prev.v==null){ const at=/^(around|about|at|the)$/.test(w)?1:0, x=String(words[i+at]||'').replace(/-?ish$/,''), a=clockOf(x); if(a!=null){ const r=/^rows?$/.test(words[i+at+1]||'')?1:0; return {into:{v:a,say:'go to '+hm(a)},len:at+1+r}; } return null; }
  if(/^(in|into|to)$/.test(w)&&words[i+1]==='a'&&words[i+2]==='row'&&words[i+3]==='of'&&/^(its|their)$/.test(words[i+4]||'')&&words[i+5]==='own') return {tok:{t:'arr',k:'move',v:'new',say:'a row of their own',cv:true},len:6}; /* in a row of its own: past the word list's four words, and before its "in a row" */
  const n=/^\d+$/.test(w)?+w:NUMW.indexOf(w)>0?NUMW.indexOf(w)+1:0; /* "one per row" stays pick one */
  if(n&&(words[i+1]==='per'||words[i+1]==='a'||words[i+1]==='to'||words[i+1]==='on'||words[i+1]==='each')&&/^(row|line)$/.test(words[i+2]||'')) return {tok:{t:'arr',k:'zoom',v:{per:n},say:n+' per row',cv:true},len:3};
  if(n&&/^(across|wide|columns?|cols?)$/.test(words[i+1]||'')) return {tok:{t:'arr',k:'zoom',v:{per:n},say:n+' per row',cv:true},len:2};
  const lead=/^(every|by|per|in|at)$/.test(w)?1:0, m=words[i+lead], u=words[i+lead+1], k=/^\d+$/.test(m||'')?+m:m==='an'||m==='one'?1:0;
  if(k&&UNITW[u]&&(lead||/^(rows?|gaps?|breaks?)$/.test(words[i+lead+2]||''))){ const tail=/^(rows?|gaps?|breaks?)$/.test(words[i+lead+2]||'')?1:0; return {tok:{t:'arr',k:'breaks',v:k*UNITW[u],say:'every '+k+' '+u,cv:true},len:lead+2+tail}; }
  const g=/^(\d+)(min|mins|m|h|hr|hrs)$/.exec(m||''); if(g&&(lead||/^(rows?|gaps?|breaks?)$/.test(words[i+lead+1]||''))){ const tail=/^(rows?|gaps?|breaks?)$/.test(words[i+lead+1]||'')?1:0; return {tok:{t:'arr',k:'breaks',v:+g[1]*UNITW[g[2]],say:'every '+g[1]+' '+g[2],cv:true},len:lead+1+tail}; }
  return null; }
// Stars and colour labels (Pick only; written to the sidecar as xmp:Rating / xmp:Label): "5 stars to the best of each burst", "3-star these",
// "label the family formals blue", "blue label the skyline", "no stars", "unlabel these". A star keeps the photo, as the 1–5 keys do.
const COLOURS={red:'Red',yellow:'Yellow',green:'Green',blue:'Blue',purple:'Purple',violet:'Purple'};
// Bands (owner 2026-12-03, "put all the people on top and non people below"): the photos named in one band, the rest in another, nothing hidden;
// the canvas draws them with a divider each (luminaCanvas.arrange({bands}), Fable's). The parse passes the words' intent, say: 'split' when they place
// the photos (on top, below, split, separate), null when they only order them (first, then the rest): the canvas picks split or highlight.
// "… and non people below" after "people on top" is the same split said twice, read as one. "separate X from Y": Y is a band of its own (band2).
const BANDREST=/^(the rest|rest|everything else|everything|the others|others|all the rest|all else|the remainder)$/, BANDLOW=/^(below|underneath|beneath|after|last|at the bottom|on the bottom|down below|at the end)$/;
function bandsAt(words,i,prev){ const w=words[i], nx=words[i+1]||'', at=(k,n)=>words.slice(k,k+n).join(' '), sc=prev&&prev.t==='scope', bursts=words.some(x=>/^bursts?$/.test(x));
  const tail=k=>{ /* "and non people below", "then the rest", ", the rest after": the other half said, taken in */ let j=k; if(/^(and|then|with|,)$/.test(words[j]||'')) j++; if(words[j]==='then') j++;
    for(let L=1;L<=5&&j+L<=words.length;L++){ const lo=[2,1].find(n=>BANDLOW.test(at(j+L,n))); if(lo&&j>k) return j+L+lo-k; if(BANDREST.test(at(j,L))&&j+L===words.length&&j>k) return j+L-k; }
    if(j>k&&[3,2,1].some(n=>BANDREST.test(at(j,n))&&j+n===words.length)) return words.length-k; return 0; };
  const up=[['on','top'],['at','the','top'],['up','top'],['on','the','top'],['to','the','top'],['above','the','rest'],['above','everything','else'],['above','the','others']].find(p=>at(i,p.length)===p.join(' '));
  if(up&&sc){ const n=up.length; return {tok:{t:'arr',k:'bands',v:{first:true,say:'split'},say:'on top'},len:n+tail(i+n)}; }
  const dn=[['at','the','bottom'],['on','the','bottom'],['below','the','rest'],['under','the','rest'],['below'],['underneath']].find(p=>at(i,p.length)===p.join(' '));
  if(dn&&sc&&(i+dn.length===words.length||/^(and|then)$/.test(words[i+dn.length]||''))){ const n=dn.length; return {tok:{t:'arr',k:'bands',v:{first:false,say:'split'},say:'at the bottom'},len:n+tail(i+n)}; }
  if(w==='first'&&sc&&!bursts){ const t=tail(i+1); if(t||i+1===words.length) return {tok:{t:'arr',k:'bands',v:{first:true,say:null},say:'first'},len:1+t}; } // people first, then the rest
  if(w==='last'&&sc&&!bursts&&(i+1===words.length||/^(and|then)$/.test(nx))) return {tok:{t:'arr',k:'bands',v:{first:false,say:null},say:'last'},len:1+tail(i+1)};
  if((w==='split'||w==='divide')&&/^(by|into|on)$/.test(nx)&&!/^(day|days|camera|cameras|lens|lenses|time|hour|scene|scenes|source|similar|focus)$/.test(words[i+2]||'')) return {tok:{t:'arr',k:'bands',v:{first:true,say:'split'},say:'split'},len:2+(words[i+2]==='the'?1:0)};
  if(w==='separate'||(w==='split'&&/^(out|off)$/.test(nx)&&words[i+2]!=='of')) return {tok:{t:'arr',k:'bands',v:{first:true,say:'split'},say:'split'},len:w==='separate'&&/^(out|off)$/.test(nx)?2:w==='split'?2:1};
  if(prev&&(w==='from'||w==='and')&&words.slice(0,i).some(x=>x==='separate')){ const r=[3,2,1].find(n=>BANDREST.test(at(i+1,n))&&i+1+n===words.length); if(r) return {len:1+r}; if(w==='from') return {two:true,len:1}; } // separate X from the rest: X and the rest; from Y: Y a band too
  return null; }
function rateAt(words,i,eat){ const w=words[i], nx=words[i+1]||'', num=x=>/^[0-5]$/.test(x)?+x:x==='zero'||x==='no'?0:NUMW.indexOf(x)>=0&&NUMW.indexOf(x)<5?NUMW.indexOf(x)+1:-1;
  const one=/^([0-5])-?stars?$/.exec(w); if(one) return {tok:{t:'arr',k:'rate',v:+one[1],say:one[1]+' stars'},len:1};
  if(/^stars?$/.test(nx)&&num(w)>=0) return {tok:{t:'arr',k:'rate',v:num(w),say:num(w)?num(w)+' stars':'no stars'},len:2};
  if(/^(unstar|un-star|unrate|un-rate)$/.test(w)) return {tok:{t:'arr',k:'rate',v:0,say:'no stars'},len:1};
  if(/^(unlabel|unlabelled|unlabeled)$/.test(w)||(w==='no'&&/^(label|labels|colou?r)$/.test(nx))) return {tok:{t:'arr',k:'label',v:'',say:'no label'},len:w==='no'?2:1};
  if(COLOURS[w]&&/^(label|labels|labelled|labeled)$/.test(nx)) return {tok:{t:'arr',k:'label',v:COLOURS[w],say:w+' label'},len:2};
  if(/^(label|labels|labelled|labeled|colou?r|colou?red|tag)$/.test(w)){ for(let j=i+1;j<words.length;j++){ if(COLOURS[words[j]]&&!/^(sky|skies)$/.test(words[j+1]||'')){ eat.add(j); return {tok:{t:'arr',k:'label',v:COLOURS[words[j]],say:words[j]+' label'},len:1}; } } return w==='tag'?null:{tok:{t:'arr',k:'label',v:null,say:'label'},len:1}; }
  return null; }
// The camera's numbers and a head count, said with a number (Pick only, ask-capabilities 2026-12-03): 85mm, 85 mm, f/1.8, f 1.8, iso 6400, 6400 iso, 1/15,
// 3 people, 5+ people, and a comparison before any of them (more than 5 people, over iso 3200, under f2, slower than 1/30, at least 3 faces).
// A range is [lo, hi], inclusive; 1e9 is no upper end. The second body: the camera with fewer photos in the shoot.
const CMPW=[['more than',1],['greater than',1],['over',1],['above',1],['at least',2],['or more',2],['and up',2],['plus',2],['higher than',1],['slower than',1],['bigger than',1],['longer than',1],
  ['fewer than',-1],['less than',-1],['under',-1],['below',-1],['at most',-2],['up to',-2],['or less',-2],['or fewer',-2],['lower than',-1],['faster than',-1],['shorter than',-1],['smaller than',-1],['wider than',-1]];
const PPLW=/^(people|persons|person|ppl|faces|face|folks|guests|of them|humans|subjects)$/;
const numW=w=>/^\d+(\.\d+)?$/.test(w||'')?+w:NUMW.indexOf(w)>=0?NUMW.indexOf(w)+1:w==='a'||w==='an'?null:null;
function camAt(words,i,ctx){ const two=words.slice(i,i+2).join(' '); let cmp=0,c0=0; for(const [w,d] of CMPW){ if(w.includes(' ')?two===w:words[i]===w){ if(d!==2&&d!==-2||w==='at least'||w==='at most'||w==='up to'){ cmp=d; c0=w.split(' ').length; } break; } }
  const j=i+c0, w=words[j]||'', nx=words[j+1]||'', n2=words[j+2]||'';
  // a trailing comparison: "5 people or more", "iso 3200 and up", "5+ people"
  const tail=k=>{ const t=words.slice(k,k+2).join(' '); for(const [x,d] of CMPW) if((d===2||d===-2)&&t===x) return {d,len:2}; return {d:0,len:0}; };
  const range=(n,d,exact,lo0)=>d>0?[d===2?n:n+(exact?1:0.001),1e9]:d<0?[lo0||0,d===-2?n:n-(exact?1:0.001)]:null;
  let m, tok=null, len=0;
  if((m=/^(\d{1,4})mm$/.exec(w))||(/^\d{1,4}$/.test(w)&&/^(mm|millimetre|millimeter|millimetres|millimeters)$/.test(nx))){ const n=+(m?m[1]:w); len=m?1:2; const t=tail(j+len); const d=cmp||t.d; len+=t.len; tok={t:'scope',k:'fl',v:range(n,d,false)||[n-1,n+1]}; }
  else if((m=/^f\/?(\d+(?:\.\d+)?)$/.exec(w))||(w==='f'&&/^\d+(\.\d+)?$/.test(nx))||(/^(aperture|f-stop|fstop)$/.test(w)&&/^f?\/?\d+(\.\d+)?$/.test(nx))){ const n=+(m?m[1]:String(nx).replace(/^f?\/?/,'')); len=m?1:2; const t=tail(j+len), d=cmp||t.d; len+=t.len; tok={t:'scope',k:'fnum',v:d?(d>0?[n+0.001,1e9]:[0,n]):[n-0.05,n+0.05]}; if(d===2) tok.v=[n,1e9]; if(d===-2) tok.v=[0,n]; }
  else if(w==='iso'&&/^\d{2,6}$/.test(nx)){ const n=+nx; len=2; const t=tail(j+2), d=cmp||t.d; len+=t.len; tok={t:'scope',k:'iso',v:range(n,d,true)||[n,n]}; }
  else if(/^\d{2,6}$/.test(w)&&nx==='iso'){ const n=+w; len=2; const t=tail(j+2), d=cmp||t.d; len+=t.len; tok={t:'scope',k:'iso',v:range(n,d,true)||[n,n]}; }
  else if(/^iso\d{2,6}$/.test(w)){ const n=+w.slice(3); len=1; tok={t:'scope',k:'iso',v:range(n,cmp,true)||[n,n]}; }
  else if((m=/^1\/(\d{1,5})s?$/.exec(w))||(m=/^(\d+(?:\.\d+)?)(s|sec|secs|seconds?)$/.exec(w))){ const sec=m[0].startsWith('1/')?1/+m[1]:+m[1]; len=1; const t=tail(j+1), d=cmp||t.d; len+=t.len; tok={t:'scope',k:'exp',v:d>0?[sec,1e9]:d<0?[0,sec]:[sec*0.97,sec*1.03]}; }
  else { const pl=/^(\d+)\+$/.exec(w), n=pl?+pl[1]:numW(w); if(n!=null&&n>=0&&n<200){ let k=j+1; if(/^(or|and)$/.test(nx)&&/^(more|up)$/.test(n2)) {} if(PPLW.test(words[k]||'')||(words[k]==='of'&&words[k+1]==='them')){ len=1+(words[k]==='of'?2:1); const t=tail(j+len), d=pl?2:cmp||t.d; len+=t.len; tok={t:'scope',k:'ppl',v:range(n,d,true,0)||[n,n]}; if(d<0&&tok.v[0]===0) tok.v[0]=1; } } }
  if(tok) return {tok,len:c0+len};
  // the second camera (the body with fewer photos), the main one
  const B=ctx&&ctx.bodyN?Object.entries(ctx.bodyN).sort((a,b)=>b[1]-a[1]):[];
  if(B.length>1){ const t3=words.slice(i,i+3).join(' '), t2=two; const sec=/^(second|2nd|other|b|backup|another)( body| camera| cam)$/.test(t2)||/^the (second|2nd|other|b|backup) (body|camera|cam)$/.test(t3), main=/^(main|first|1st|a|primary)( body| camera| cam)$/.test(t2)||/^the (main|first|1st|primary) (body|camera|cam)$/.test(t3);
    if(sec||main){ const b=sec?B[B.length-1][0]:B[0][0]; return {tok:{t:'scope',k:'body',v:b,say:String(b).toLowerCase()},len:/^the$/.test(words[i])?3:2}; } }
  return null; }
// attribute words (LuminaAsk.SIG): where the grammar leaves a word unknown that SIG reads ("least grainy", "warmest", "iso above 5000"),
// or where the line asks for it (ctx._sigAll: the grammar's plan found nothing to do), SIG takes the clause's attribute words, each
// with its degree word, cut, count and "first"; the grammar keeps the rest ("dark frames only, least grainy": frames and only are its)
const SIG_CMP=/^(above|over|more|greater|than|at|least|most|past|under|below|less)$/, SIG_NUM=/^(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|dozen|twenty)$/;
function sigSpans(words,U,all,kinds){
  const fw=words.map(w=>SIG.TYPO[w]||w), q=fw.join(' '), R0=SIG.read(q); if(!R0) return null;
  const used=fw.map(()=>false), span=new Map();
  for(const tm of R0.terms){ const pw=String(tm.word).split(' '); let j=-1;
    for(let k=0;k+pw.length<=fw.length&&j<0;k++) if(pw.every((w,x)=>fw[k+x]===w&&!used[k+x])) j=k;
    if(j<0) return null; // a word read another way than the line has it: leave the clause to the grammar
    const dw=tm.deg?String(tm.deg).split(' '):[]; let s=j, e=j+pw.length;
    if(dw.length&&dw.every((w,x)=>fw[j-dw.length+x]===w)) s=j-dw.length; else if(tm.not&&/^(too|very|so|that|overly|super)$/.test(fw[j-1]||'')&&/^(not|no|isn't|aren't)$/.test(fw[j-2]||'')) s=j-2;
    if(tm.cutN){ while(e<fw.length&&SIG_CMP.test(fw[e])) e++; if(/^\d/.test(fw[e]||'')) e++; }
    if(fw[e]==='first') e++; else if(fw[e]==='on'&&fw[e+1]==='top') e+=2; else if(fw[e]==='at'&&fw[e+1]==='the'&&fw[e+2]==='top') e+=3;
    if(fw[e]==='here') e++; // the noisiest iso here: in this shoot, not the imported-already state
    for(let k=s;k<e;k++) used[k]=true; span.set(tm.at,[s,e]); }
  const want=new Set([...span].filter(([,[s,e]])=>all||[...Array(e-s).keys()].some(x=>U.has(s+x))).map(([at])=>at)); if(!want.size) return null;
  const R1=SIG.read(q,null,tm=>want.has(tm.at)); if(!R1) return null;
  const claim=fw.map(()=>-1), at=new Map(); let n=0;
  const take=(s,e,tok)=>{ for(let k=s;k<e;k++) claim[k]=n; at.set(s,{e,tok}); n++; };
  for(const tm of R1.terms){ const [s,e]=span.get(tm.at); take(s,e,n?{t:'sig'}:{t:'sig',steps:R1.steps,terms:R1.terms,q}); }
  const top=R1.steps.find(x=>x.op==='top'); if(top){ const k=fw.findIndex((w,i)=>claim[i]<0&&SIG_NUM.test(w)); if(k>=0&&!(kinds&&kinds[k]==='verb')) take(fw[k-1]==='top'&&claim[k-1]<0?k-1:k,k+1,{t:'sig'}); else R1.steps.splice(R1.steps.indexOf(top),1); } // "the best two": the count is the verb's, not SIG's
  return {at,claim}; }
// SIG run on the photos the rest of the statement found (bands are this set's thirds); kept per set, since the line resolves one
// statement many times a keystroke
const SGC=new WeakMap();
function sigRun(sg,set){ const key=set.map(it=>it.id).join('\u0001'), C=SGC.get(sg); if(C&&C.key===key) return C.out;
  const out=SIG.apply({steps:sg.steps.map(x=>Object.assign({},x)),terms:sg.terms,q:sg.q},set); SGC.set(sg,{key,out}); return out; }
function parse(text,ctx){ ctx=ctx||{}; const P=parse0(text,ctx,null); if(S||!P.words.length) return P;
  const U=new Set(); P.kinds.forEach((k,j)=>{ if(k==='unknown') U.add(j); });
  if(P.kinds.includes('live')){ const Q=parse0(String(text)+' ',ctx,null); if(Q.words.length===P.words.length) Q.kinds.forEach((k,j)=>{ if(k==='unknown'&&P.kinds[j]==='live') U.add(j); }); } // a word still being typed counts once it would be unknown finished
  if(!U.size&&!ctx._sigAll) return P;
  const G=sigSpans(P.words,U,!!ctx._sigAll,P.kinds); return G?parse0(text,ctx,G):P; }
const SHORT={'seperate':'separate','seperately':'separately','nite':'night','nites':'nights','tonite':'tonight','crispst':'crispest','crispist':'crispest','sharpst':'sharpest','topp':'top','thx':'pls','thanx':'pls','thanks':'pls','ty':'pls','n':'and','&':'and','similarity':'similar','lil':'little','smol':'small','pix':'pics','pic':'pic','kiddos':'kids','kiddo':'kid','plz':'pls','imgs':'images','img':'image','w/':'with','w/o':'without','w':'with','burts':'bursts','brusts':'bursts','burst':'burst','frist':'first','fisrt':'first','stak':'stack','staks':'stacks','ppl':'people','peeps':'people','1st':'first','teh':'the','hte':'the','u':'you','ur':'your','pics':'pics','thru':'through'};
function parse0(text,ctx,G){
  ctx=ctx||{}; const raw=String(text||''), open=raw.length>0&&!/\s$/.test(raw);
  const words=raw.toLowerCase().replace(/([a-z0-9])\/(?=(?:those|these|them|the|and|only|just|show|now|then|after|before|which|what|how|keep|put|move|find|day|from)\b)/g,'$1 ') /* "day 2/those after 6pm": a / typed into a line that answered (7304953e as32); a path (/tmp/out, T7/Finals) keeps its / */.replace(/[,;.!?]+(?=\s|$)/g,' ').replace(/[,;]+/g,' ').replace(/\b(lamp|street) (posts?|lights?)\b/g,(m,a,b)=>a==='lamp'?'lamppost':'streetlights').replace(/\b(group|sort|arrange|order)\s+(?:them|these|those|all|everything|the photos)\s+by\b/g,'$1 by').replace(/\ball of (them|these|those)\b/g,'$1 all').replace(/\bwhere (?:the )?highlights (?:are|get|got) (?:blown|clipped)(?: out)?\b/g,'the blown highlights').replace(/^\s*(?:can|could|may) (?:i|you) (?:please )?(?:have|get|see)\b/,'show').replace(/\s*\bon the side(?: somewhere)?\b|\s+somewhere\b/g,' ').replace(/\bthe (?:\d{1,3}|two|three|four|five|six|seven|eight|nine|ten) ((?:photos?|pics?|pictures?|shots?) of)\b/g,'the $1').replace(/\s*,?\s*while i (?:scroll|look (?:at|through)|go through|browse|cull|work (?:on|through)|sort) (?:through )?(?:the rest|the others|everything else|the shoot|the grid)\b/g,' ').replace(/\s*,?\s*(?:but )?(?:dont|don't|do not) move (?:them|those|these|it)(?:,?\s*(?:just )?show (?:them|those|these|it))?\b/g,' ').replace(/\b(?:split|break|divide|separate|sort|arrange|rows?)(?:\s+(?:it|them|these|everything|the shoot))?(?:\s+up)?\s+(?:by|into|per)\s+(?:the\s+)?hours?\b|\bhourly\b|\bhour by hour\b|\ba row (?:per|an|each) hour\b|\ban hour (?:a|per) row\b/g,'group by hour').replace(/\b(compare|side by side)\s+(?:the\s+|these\s+|those\s+)?(?:two|2|both|three|3|four|4)\b/g,'$1 the').replace(/\b(?:that|which)\s+(?:could|would|might|can)\s+(?:be|make|work as)\s+(?:good\s+|nice\s+|great\s+)?(?:phone\s+|iphone\s+|lock ?screen\s+|desktop\s+)?(?:wallpapers?|backgrounds?|lock ?screens?)\b/g,' ').replace(/\b((?:rank|sort|order)\s+(?:them\s+|these\s+|all\s+of\s+them\s+|everything\s+)?by\s+\w+)\s+(?:inside|within|in)\s+(?:each|every)\s+(?:row|section|hour|day|group)\b/g,'$1').replace(/\s+so\s+(?:that\s+)?i\s+can\s+see\s+what(?:'s|s| is)\s+in\s+and\s+(?:what(?:'s|s| is)\s+)?out\b/g,' ').replace(/\s*,?\s*but\s+keep\s+(?:the\s+)?(?:time\s+order|times?|order)\s+(?:inside|within|in)\s+(?:each|every)\s+(?:section|row|hour|day|group)\b/g,' ').replace(/\s+and\s+(?:inside|within|in)\s+each\s+hour\s+/g,' and ').replace(/\b(?:and\s+)?(?:then\s+)?open\s+(?:up\s+)?(?:the\s+)?(?:biggest|largest)\s+(?:one|stack|burst)\b/g,' open the stack').replace(/\bby how (\w+) (?:the |their |its )?(\w+) (?:is|are|looks?|seems?)\b/g,'by $1 $2').replace(/\s*(?:and\s+)?(?:put|add|show)\s+(?:a\s+)?(?:score\s+chips?|score\s+badges?|scores?)\s+on\s+(?:every|each|all(?:\s+the)?)\s+(?:photos?|tiles?|shots?|ones?)\b/g,' ').replace(/^(\s*how many)(?:\s+(?:photos|pics|shots|ones|of them|of these|of those|frames))?\s+(?:have|had|got|has)\b/,'$1').replace(/\b(?:from\s+)?(?:a\s+(?:few\s+)?)?(?:different|various|varied|several)\s+(?:places|spots|locations|scenes|setups)\b|\bnot all (?:of )?the\b/g,m=>/^not/.test(m)?'not the':' ').replace(/^\s*(show (?:me )?)?(?:the |my |all )?(?:stars|star ratings|ratings)\s*$/,'$1rated').replace(/(?<!\b(?:day|days|row|rows|stack|stacks|burst|bursts|set|part|hour|section|group|top)\s)\b(?:the\s+)?(\d{1,3}|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty)\s+(best|sharpest|crispest)\b/g,(m,n,b)=>b+' '+({two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,twelve:12,fifteen:15,twenty:20}[n]||n)).replace(/\b(?:hide|drop|skip|leave out|take out|without)\s+(?:everything|all|the ones|what|anything|whatever|photos)?\s*(?:i've|ive|i have|i|that i've|that i have)?\s*(?:already\s+)?(?:kept|keepers|picked)\b/g,'not kept').replace(/\b(not kept)\s+and\s+(?:show\s+(?:me\s+)?)?what(?:'s| is)\s+left\b/g,'$1').replace(/(?:\s*\band)?\s*\b(?:skip|leave out|ignore|pass over|drop)\s+(?:any|the|all|all the|every)?\s*(?:bursts?|stacks?)\s+(?:where|with|that have|in which|without)\s+(?:nobody|no ?one|no people|no faces?|people)(?:\s+(?:is|are))?(?:\s+in\s+(?:it|them))?\b|(?:\s*\band)?\s*\bskip\s+(?:any|the|all|all the|every)?\s*empty\s+(?:bursts?|stacks?)\b/g,' bursts with people').replace(/\b(a few|a couple(?: of)?|couple|some|two|three|2|3) (more|fewer|less) (per row|across|in a row|a row|on a row)\b/g,(x,k,w,r)=>Array(/three|3|few/.test(k)?3:2).fill(w+' '+r).join(' ')) /* a few more per row: that many steps (motion f04) */ /* group them by similarity: a grouping, not one stack (mine-23) */.split(/\s+/).filter(Boolean).flatMap(w=>{ const m=/^(\d+|[a-z]{2,})(and|then)$/.exec(w); return m&&!KNOWN(ctx).has(w)&&(/^\d/.test(m[1])||KNOWN(ctx).has(m[1]))?[m[1],m[2]]:[w]; }) /* a word run into the next: towerand, 2and, itand */.map(w=>SHORT[w]||w) /* w/ eyes open, biggest groups 1st, teh (live-check ask-ship as16, as24) */, toks=[]; let tail='', not=false, or=false, band2=false;
  // a camera, lens or source by its name: the whole name (up to three words), or a part that fits only one
  const NAMES=[['bodies','body'],['lenses','lens'],['sources','src'],['people','who']].flatMap(([list,k])=>(ctx[list]||[]).map(x=>({k,v:x,n:norm(x)})));
  const tokOf=x=>({t:'scope',k:x.k,v:x.v,say:String(x.v).toLowerCase()});
  const named=i=>{ for(const L of [3,2,1]){ if(i+L>words.length) continue; const n=norm(words.slice(i,i+L).join('')), x=n&&NAMES.find(x=>x.n===n); if(x) return {tok:tokOf(x),len:L,exact:true}; }
    const n=norm(words[i]), part=n.length>=2?NAMES.filter(x=>x.n.includes(n)):[]; return part.length===1?{tok:tokOf(part[0]),len:1,exact:false}:null; };
  // something seen in the photos (a Vision label, up to three words; "dogs" finds "dog"), or a word read in one ("says exit")
  const near=t=>({v:[Math.max(0,t-10),Math.min(1440,t+11)]}); // around 9:30: ten minutes either side
  // a clock said without am / pm ("after 9:30") is read in the half of the day the photos are in: 21:30 on a night shoot (2026-12-03)
  const HRS=ctx.hours||[], hasH=(a,b)=>HRS.some(h=>h>=a&&h<=b), pm=(t,w)=>t==null||t>=720||/[ap]m$/.test(w||'')||!HRS.length||hasH(Math.floor(t/60)-1,Math.floor(t/60)+1)||!hasH(Math.floor(t/60)+11,Math.floor(t/60)+13)?t:t+720;
  const clk=w=>pm(clockOf(w),w);
  const timeAt=i=>{ const w=words[i], a=clk(words[i+1]);
    if((w==='around'||w==='about'||w==='approx'||w==='approximately'||w==='circa'||w==='at')&&a!=null) return {...near(a),len:2};
    const ish=/^(.+?)-?ish$/.exec(w); if(ish&&clockOf(ish[1])!=null) return {...near(clk(ish[1])),len:1};
    if(/[:.]\d\d$|[ap]m$/.test(w)&&clockOf(w)!=null) return {...near(clk(w)),len:1}; // the 9:19 row
    if((w==='before'||w==='until'||w==='till')&&a!=null) return {v:[0,a],len:2};
    if((w==='after'||w==='since')&&a!=null) return {v:[a+1,1440],len:2};
    if(w==='from'&&a!=null&&/^(on|onwards?)$/.test(words[i+2]||'')) return {v:[a,1440],len:3}; // from 9:30 on
    if((w==='between'||w==='from')&&a!=null&&(words[i+2]==='and'||words[i+2]==='to'||words[i+2]==='till')){ const b=clk(words[i+3]); if(b!=null&&b>a) return {v:[a,b+1],len:4}; }
    return null; };
  const TAGS=ctx.tags||[], tagAt=i=>{ for(const L of [3,2,1]){ if(i+L>words.length) continue; const p=words.slice(i,i+L).join(' '), t=TAGS.includes(p)?p:(/s$/.test(p)&&TAGS.includes(p.slice(0,-1))?p.slice(0,-1):/es$/.test(p)&&TAGS.includes(p.slice(0,-2))?p.slice(0,-2):null); if(t) return {tok:{t:'scope',k:'tag',v:t,say:t,w:p},len:L}; } return null; };
  const sceneAt=i=>{ const w=words[i], L=WORDS.scene[w]||WORDS.scene[w.replace(/s$/,'')]; if(!L) return null; const hit=L.filter(t=>TAGS.includes(t)); return hit.length?hit.map(t=>({t:'scope',k:'tag',v:t,say:t,w})):null; };
  const scope=t=>{ if(band2) t=Object.assign({},t,{band:2}); const orw=t.orw, n=not; if(orw) delete (t=Object.assign({},t)).orw; toks.push(Object.assign({},t,{not:orw?toks[toks.length-1].not:n},(orw||or)&&toks.length&&toks[toks.length-1].t==='scope'?{or:true}:{})); if(!orw){ not=false; or=false; } };
  // how each word was read, for the line to paint as it is typed: scope / verb / arr, 'fill' (a word that only joins), 'unknown', 'live' (still being typed)
  const kinds=words.map(()=>'fill'), own=words.map(()=>-1); let i0=0, n0=0, sig0=''; // own: which of toks each word went into (-1: none), so a part of the phrase can be taken out again
  const mark=i=>{ const L=toks[toks.length-1], sig=L?JSON.stringify(L):''; let k='fill'; if(toks.length>n0) k=L.t==='unknown'?(L.live?'live':'unknown'):L.t==='sig'?'scope':L.t; else if(L&&toks.length===n0&&sig!==sig0) k=L.t; /* a number or a "by" word taken into the word before */ for(let j=i0;j<i;j++){ kinds[j]=k; own[j]=k==='fill'?-1:toks.length-1; } i0=i; n0=toks.length; sig0=sig; };
  const eat=new Set(); // a word read with one before it ("label the formals blue": blue goes with label)
  for(let i=0;i<words.length;mark(i)){
    if(G&&G.at.has(i)){ const g=G.at.get(i); toks.push(g.tok); i=g.e; continue; } // attribute words: SIG's (sigSpans)
    const w=words[i], prev=toks[toks.length-1], wantsBy=!!(prev&&prev.t==='verb'&&prev.k==='group'&&prev.by==null);
    if(eat.has(i)){ i++; continue; }
    if(!S&&/^(split|group|break|divide|separate|sort|arrange)$/.test(w)){ const r=words.slice(i+1,i+4).join(' '), m=/^(?:(?:up )?(?:by|into|per) (?:the )?(?:hour|hours)|(?:it |them |these )?hourly)\b/.exec(r); if(m){ toks.push({t:'arr',k:'group',v:'hour'}); i+=1+m[0].split(' ').length; continue; } } // split by hour: a row per hour on the canvas, not similar groups (live91 mine-20)
    if(!S){ const rl=rateAt(words,i,eat); if(rl){ toks.push(rl.tok); i+=rl.len; continue; } } // stars and colour labels: 5 stars, 3-star, label … blue, blue label, unlabel
    if(S&&S.read){ const r=S.read(words,i,ctx); if(r){ scope(r.tok); i+=r.len; continue; } } // the surface's own readings: a length, a frame rate
    if(!S){ const bd=bandsAt(words,i,prev); if(bd){ if(bd.tok) toks.push(bd.tok); if(bd.two) band2=true; i+=bd.len; continue; } } // X on top, X first then the rest, split by X, separate X from Y: bands (the canvas's split)
    if(!S){ const cr=canvasAt(words,i,prev); if(cr){ if(cr.tok) toks.push(cr.tok); else if(cr.into) Object.assign(prev,cr.into); i+=cr.len; continue; } } // the canvas's moves said with a number: 3 per row, every 20 minutes, go to 9:30
    if(!S){ const cm=camAt(words,i,ctx); if(cm){ scope(cm.tok); i+=cm.len; continue; } } // 85mm, f/1.8, iso 6400, 1/15, 3 people, more than 5 people, the second body
    if(prev&&prev.t==='scope'&&prev.k==='gaze'&&prev.v==='away'&&/^(at|into|to)$/.test(w)&&/^(the|me|camera|lens|cam)$/.test(words[i+1]||'')){ i+=words[i+1]==='the'?3:2; continue; } // not looking at the camera: one thing
    if(/^[+-]?\d+(\.\d+)?$/.test(w)){ // a number belongs to the verb before it: best 5, warmer 300
      if(prev&&prev.t==='verb'&&(prev.k==='best'||prev.k==='look')&&prev.n==null){ prev.n=Math.abs(+w); i++; continue; } }
    if((w==='row'||w==='rows')&&prev&&prev.t==='scope'&&prev.k==='time'){ i++; continue; } // the 9:19 row is the time itself
    const SKYC={blue:'blue',grey:'grey',gray:'grey',white:'white',warm:'warm',golden:'warm'}; // skies that aren't blue: the colour belongs to the sky said in the same phrase
    if(SKYC[w]&&words.some(x=>x==='sky'||x==='skies')&&!(words[i+1]==='sky'||words[i+1]==='skies')){ scope({t:'scope',k:'sky',v:SKYC[w],say:SKYC[w]+' sky'}); i++; continue; }
    const tm=timeAt(i); if(tm){ scope({t:'scope',k:'time',v:tm.v,say:timeSay(tm.v)}); i+=tm.len; continue; } // before 9:30, after 9:40, between 9:20 and 9:30
    if(EDGE[w]){ const nx=words[i+1]||'', hh=nx==='half'&&/^(an? )?hour$/.test(words[i+2]||'')||(nx==='half'&&words[i+2]==='an'&&words[i+3]==='hour'), k=hh?30:/^\d+$/.test(nx)?+nx:NUMW.indexOf(nx)+1||(nx==='few'?3:nx==='couple'?2:0), u=words[i+(hh?(words[i+2]==='an'?3:2):k?2:1)]||'';
      if(hh||/^(min|mins|minutes?|m|hours?|hrs?|h)$/.test(u)){ const n=hh?30:(k||1)*(/^h/.test(u)?60:1); toks.push({t:'arr',k:'edge',v:{end:EDGE[w],min:n}}); i+=hh?(words[i+2]==='an'?4:3):k?3:2; continue; } } // the last 20 minutes, the first hour: by the clock, from the shoot's end or start
    if(EDGE[w]&&(()=>{ const nx=words[i+1]; return nx&&![2,3,4].some(L=>i+L<=words.length&&TABLE.has(words.slice(i,i+L).join(' ')))&&!/^\d+$/.test(nx)&&!NUMW.includes(nx)&&!/^(few|couple)$/.test(nx)&&!TABLE.has(nx)&&!WORDS.stop.includes(nx)&&!WORDS.noop.includes(nx)&&!tagAt(i+1)&&!sceneAt(i+1)&&!['day','hour','minute','minutes','photo','photos','shot','shots','frame','frames','one','ones'].includes(nx); })()){ toks.push({t:'unknown',w,live:false}); i++; continue; } // "first dance": the first of nothing it reads is a phrase, not the first photo (prosim 2026-12-03)
    if(EDGE[w]&&words[i+1]!=='pass'&&!(w==='first'&&[words[i-1],words[i-2]].some(x=>/^\w{3,}est$/.test(x||'')&&!EDGE[x]))){ /* biggest first, biggest stacks first: an order, not the first photo */ const nx=words[i+1]||'', k=/^\d+$/.test(nx)?+nx:NUMW.indexOf(nx)+1||(nx==='few'||nx==='couple'?(nx==='few'?3:2):0); toks.push({t:'arr',k:'edge',v:{end:EDGE[w],n:k||1}}); i+=k?2:1; continue; } // the first photo, the last few
    if(w==='keep'&&/^\d+$/.test(words[i+1]||'')){ toks.push({t:'verb',k:'best',n:+words[i+1],say:'best'}); not=false; i+=2; continue; } // keep 2 of the westin: the best 2
    if((w==='clear'||w==='clean')&&/^(the rest|rest|everything else|all the rest|the others|others)\b/.test(words.slice(i+1).join(' '))){ toks.push({t:'verb',k:'drop',say:'drop'}); not=false; i++; continue; } // clear the rest: none of the others kept
    if(w==='but'&&prev&&prev.t==='scope'&&prev.k==='where'&&prev.v==='all'){ toks.pop(); not=true; i++; continue; } // everything but the skyline
    const nw=NUMW.indexOf(w)+1; // best one, best three
    if(nw&&prev&&prev.t==='verb'&&prev.k==='best'&&prev.n==null){ prev.n=nw; i++; continue; }
    if(wantsBy&&WORDS.group[w]){ prev.by=WORDS.group[w]; prev.byWord=w; i++; continue; }
    if(prev&&prev.t==='arr'&&prev.k==='order'&&prev.v==null&&/^(them|these|those|it|all|everything|the|photos|pictures|shots|by)$/.test(w)&&words.slice(i+1).some(x=>WORDS.orderBy[x])){ i++; continue; } // order them by smiles, sort these by sharpness
    if(prev&&prev.t==='arr'&&prev.k==='order'&&prev.v==null&&WORDS.orderBy[w]){ prev.v=WORDS.orderBy[w]; i++; if(prev.v==='eyes'&&/^(open|opened)$/.test(words[i]||'')) i++; if(/^(first|on top|at the top)$/.test(words[i]||'')) i++; continue; } // rank by smiles, sort by eyes open, order by exposure
    if(!prev||prev.t!=='arr'||prev.k!=='order'){ const q2=/^(most|biggest|best|widest|brightest|happiest)$/.test(w)?words[i+1]:null, k2=w==='smiliest'||w==='happiest'||(q2&&/^(smiling|smiles|smile|smiley|smiliest)$/.test(q2))?'smile':null, L2=k2?(w==='smiliest'||w==='happiest'?1:2):0; if(k2&&/^(first|on top)$/.test(words[i+L2]||'')){ toks.push({t:'arr',k:'order',v:k2}); i+=L2+1; continue; } } // most smiling first, biggest smiles first, happiest first
    if(prev&&prev.t==='arr'&&prev.k==='order'&&prev.v!=null&&WORDS.orderBy[w]===prev.v){ i++; continue; } // warmest wb, smiliest smiles: a second word for the same ranking
    if(prev&&prev.t==='arr'&&prev.k==='order'&&prev.v==='warm'&&w==='white'&&words[i+1]==='balance'){ i+=2; continue; }
    if(prev&&prev.t==='arr'&&prev.k==='tie'&&(w==='by'||w==='on'||w==='with'||w==='using')&&WORDS.orderBy[words[i+1]]){ i+=2; continue; } // tiebreak by time: ties already go to the earlier frame
    if(w==='day'&&/^\d+$/.test(words[i+1]||'')){ scope({t:'scope',k:'day',v:+words[i+1],say:'day '+(+words[i+1])}); i+=2; continue; }
    if(/^day\d+$/.test(w)){ scope({t:'scope',k:'day',v:+w.slice(3),say:'day '+(+w.slice(3))}); i++; continue; }
    { let nl=0; for(const L of [3,2]){ if(i+L<words.length&&WORDS.not.includes(words.slice(i,i+L).join(' '))){ nl=L; break; } } if(nl){ not=true; i+=nl; continue; } } // get rid of the dark ones, other than the westin
    { const mm=/^(more|most|less|least)$/.test(w)?w:null, dg=mm?degree(words[i+1]):degree(w), dw=mm?2:1; // darker / darkest / most blurry / least sharp
      if(![2,3,4].some(L=>i+L<=words.length&&TABLE.has(words.slice(i,i+L).join(' ')))&&dg&&(mm||dg.form!=='base')){ /* a phrase the table has ("sharpest first", "older relatives") is the table's */ const sup=mm?/^(most|least)$/.test(mm):dg.form==='est', end=mm&&/^l/.test(mm)?DEGFLIP[dg.end]:dg.end, nx=words[i+dw]||'', PN=/^(ones|one|photos?|shots?|pictures?|pics|frames?|images?|takes?)$/;
        const tops=()=>{ const o=PN.test(words[i+dw]||'')&&/^(first|on|at)$/.test(words[i+dw+1]||'')?1:0; let k=0; const t=words.slice(i+dw+o,i+dw+o+3).join(' '); if(/^first\b/.test(t)) k=1; else if(/^(on top|at the top|at top)\b/.test(t)) k=/^at the/.test(t)?3:2; else if(!o&&words[i+dw]==='to'&&degree(words[i+dw+1])) k=2; return k?k+o:0; }, tk=tops(); /* the darkest ones first */
        if(sup&&prev&&prev.t==='arr'&&prev.k==='order'&&prev.v==null){ prev.v=end; i+=dw+tk; continue; } // rank by darkest (first)
        if(sup&&(tk||!TABLE.has(w)||mm)){ toks.push({t:'arr',k:'order',v:end}); i+=dw+tk; continue; } // darkest first, blurriest, most blurry first; "sharpest" alone stays the best
        if(!sup&&(mm||PN.test(nx)||/^(the|any|some|all|only|just|a)$/.test(words[i-1]||'')||!TABLE.has(w))&&end!=='newest'&&end!=='time'||(!sup&&(end==='newest'||end==='time')&&(PN.test(nx)||/^(the|any|some|all|only|just)$/.test(words[i-1]||'')))){ scope({t:'scope',k:'than',v:end,say:SAY.than[end]}); i+=dw; continue; } } } // the darker photos, more blurry ones; "make them darker" stays a look
    let hit=null,len=0; for(const L of [4,3,2,1]){ if(i+L>words.length) continue; const p=words.slice(i,i+L).join(' '); if(TABLE.has(p)){ hit=TABLE.get(p); if(hit.k==='ppl'&&(ctx.people||[]).length&&WHO2.has(p)) hit=WHO2.get(p); if(hit.k==='age'&&ctx.ages===false){ hit=null; continue; } /* no age model on this Mac (the page says so): "the kids" is a thing the image match finds */ len=L; break; } } /* "the couple": the two people Vision counted, or the named couple once the photographer has named people (people-who) */
    if(hit&&hit.t==='scope'&&hit.k==='light'&&!(ctx.dusk&&ctx.dusk.by==='light')){ hit=null; len=0; } // golden hour, the gloaming: by the shoot's own dusk (outdoor photos going dim); a shoot that doesn't show one asks the tags and the image match
    if(hit&&hit.t==='scope'&&hit.k==='col'&&len===1&&i+1<words.length){ const nx=words[i+1]; if(/^[a-z]{3,}$/.test(nx)&&!TABLE.has(nx)&&!(WORDS.stop||[]).includes(nx)&&!/^(ones|one|photos|pictures|pics|shots|frames|images|tones|toned|colours|colors|stuff|things|first|on|at|and|or|but|then|vs)$/.test(nx)){ hit=null; len=0; } } // blue gown, red dress: a colour with its thing is one thing, for the image match; blue, blue ones, red photos: the colour
    if(hit&&hit.t==='noop'){ i+=len; continue; }
    if(hit&&hit.cv&&hit.k==='stacks') while(i+len<words.length&&/^(the|all|every|each|of|them|these|those|stacks?|bursts?|back|up|out|again|frames)$/.test(words[i+len])) len++; // unfurl all the stacks, fold all of them back: one step
    if(hit){ if(hit.t==='scope') scope(hit); else { const t=Object.assign({},hit); if(t.t==='verb'&&t.k==='drop'&&/reject|discard|trash|\bbin\b|scrap/.test(words.slice(i,i+len).join(' '))) t.rej=true; /* reject: a decision, like R */ if(t.by==null) delete t.by; if(t.k==='best'&&words[i-1]==='the'&&!/^(ones|shots|photos|pictures|pics|frames|images|takes|few)$/.test(words[i+len]||'')) t.one=true; /* keep the sharpest westin: the one */ toks.push(t); not=false; } i+=len; continue; }
    if(w==='text'&&(i+1>=words.length||(WORDS.stop||PICK.stop).includes(words[i+1]))){ scope({t:'scope',k:'text',v:'*',say:'with text'}); i++; while(i<words.length&&/^(on|in|them|it)$/.test(words[i])) i++; continue; } // photos with text on them: any text
    if(WORDS.says.includes(w)&&i+1<words.length){ scope({t:'scope',k:'text',v:words[i+1],say:'says '+words[i+1]}); i+=2; continue; }
    const nm=named(i); if(nm&&nm.exact){ scope(nm.tok); i+=nm.len; continue; }
    const tg=tagAt(i), sc=(!tg||tg.len===1)&&sceneAt(i); // a word for a scene ("signs") reads as every label it may mean; a longer label said in full wins
    if(sc){ sc.forEach((t,j)=>scope(j?Object.assign({},t,{orw:true}):t)); i++; continue; }
    if(tg){ scope(tg.tok); i+=tg.len; continue; }
    const rest=words.slice(i).join(' ');
    if(open&&vocab(ctx,wantsBy).some(v=>v.startsWith(rest)&&v!==rest)&&!(rest.includes(' ')&&TABLE.has(words[words.length-1]))){ tail=rest; break; } // still being typed; words that end on a whole word it knows ("with people", though "with people only" starts so) are read as they are
    if(nm){ scope(nm.tok); i++; continue; }
    if(WORDS.not.includes(w)&&i+1<words.length){ not=true; i++; continue; }
    if(w==='or'&&prev&&prev.t==='scope'&&i+1<words.length){ or=true; i++; continue; } // people or food: either one, whatever their kinds
    if(w==='and'&&prev&&prev.t==='scope'&&prev.k==='tag'&&i+1<words.length&&!TABLE.has(words[i+1])&&(tagAt(i+1)||sceneAt(i+1))){ or=true; not=!!prev.not; i++; continue; } // signs and storefronts: a list of things seen means either, and a "toss" before it covers the list
    if(WORDS.stop.includes(w)){ i++; continue; }
    if(/[a-z]/.test(w)&&w.length>=3&&(ctx.read||[]).some(x=>readAs(fold(x),w))){ scope({t:'scope',k:'text',v:w,say:'says '+w}); i++; continue; } // goodfellas: a name on a sign, read in the photo
    const last=i===words.length-1; toks.push({t:'unknown',w,live:open&&last}); if(open&&last) tail=w; i++;
  }
  for(let j=i0;j<words.length;j++) kinds[j]='live'; // the loop stopped at a word still being typed
  // "keep the tower even if soft": what follows even if / even though / even when is a concession, not a filter (live91 hard-8)
  if(!S) for(let j=0;j<words.length-1;j++) if(words[j]==='even'&&/^(if|though|when)$/.test(words[j+1])){ for(let k=j;k<words.length;k++){ const o=own[k]; if(o>=0&&toks[o]){ const t=toks[o]; toks[o]={t:'gone'}; kinds[k]='fill'; if(t.t==='scope'||t.t==='sig') break; } else kinds[k]='fill'; } break; }
  // "neon signs": next to a word for a thing the line can't read, neon is part of what the photo shows (one phrase for the image match, as "red car"), not the colourful measure (live91 mine-12)
  if(!S) for(let j=0;j<words.length-1;j++) if(words[j]==='neon'){ const o=own[j], o2=own[j+1]; if(o>=0&&o2>=0&&o!==o2&&toks[o]&&toks[o].t==='sig'&&toks[o2]&&toks[o2].t==='unknown'){ toks[o]={t:'unknown',w:'neon'}; kinds[j]='unknown'; } }
  // "tell me which is sharper", "which one looks darker": a question of order, the comparative first, never a filter (live91 mine-27)
  if(!S) for(let j=0;j<words.length;j++) if(words[j]==='which'){ let k=j+1; if(/^(one|ones)$/.test(words[k]||'')) k++; else if(words[k]==='of'&&/^(them|these|those|the)$/.test(words[k+1]||'')){ k+=2; if(words[j+2]==='the'&&/^(two|three|both)$/.test(words[k]||'')) k++; }
    if(!/^(is|are|looks|look|seems|'s)$/.test(words[k]||'')) continue; k++; const o=own[k], CMPW={darker:'dark',brighter:'bright',lighter:'bright',sharper:'sharp',softer:'soft',blurrier:'soft'}; if(o>=0&&toks[o]&&(toks[o].t==='scope'&&toks[o].k==='than'||toks[o].t==='verb'&&toks[o].k==='look'&&CMPW[words[k]])){ toks[o]={t:'arr',k:'order',v:toks[o].t==='scope'?toks[o].v:CMPW[words[k]]}; kinds[k]='arr'; } } // "which one is darker" asks, it never darkens
  // "mark them all keepers", "mark all dancing photos rejects": keepers / rejects after mark (make, set, flag) are what to do, not who (live-check ask-ship as34, as44)
  { const m=S?-1:words.findIndex(w=>/^(mark|make|set|flag|call)$/.test(w)); if(m>=0&&!toks.some(t=>t.t==='verb'&&t.k!=='show')) for(let j=m+1;j<words.length;j++){ const o=own[j], t=toks[o]; if(!t||t.t!=='scope'||t.not) continue;
      if(t.k==='keep'&&t.v===true){ toks[o]={t:'verb',k:'keep',say:'keep'}; kinds[j]='verb'; break; } if(t.k==='dec'&&t.v==='out'){ toks[o]={t:'verb',k:'drop',say:'drop',rej:true}; kinds[j]='verb'; break; } } }
  // "and the river too", "night and the river too", "also the bikes": more of the set, never "only" (live-check motion f10)
  let add=false; if(!S&&words.length>1){ const L=words.length; add=/^(and|also|plus)$/.test(words[0])||words[L-1]==='too'||(words[L-2]==='as'&&words[L-1]==='well');
    if(add){ for(let j=0;j<L;j++){ const o=own[j]; if(!((words[j]==='too'&&j===L-1)||(j>=L-2&&words[L-2]==='as'&&words[L-1]==='well')||(j===0&&/^(and|also|plus)$/.test(words[j])))) continue; if(o>=0&&toks[o]&&toks[o].t==='unknown') toks[o]={t:'gone'}; kinds[j]='fill'; }
      let seen=false, last=-1; for(let j=0;j<L;j++){ const o=own[j]; if(o<0||o<=last) continue; const f=last+1, t=toks[f]; last=o; if(!t||t.t!=='scope') continue; /* a word's first token: "river" also brings water, already an or */ if(seen&&!t.or&&!t.not&&words.slice(0,j).some(w=>/^(and|also|plus)$/.test(w))) toks[f]=Object.assign({},t,{or:true}); seen=true; } } }
  // "show me the best 10 for instagram": a look at them; a Save runs only when the ask says save, export or send (live91 on ask-ship 18d35d2f)
  if(!S&&!words.some(w=>/^(save|saved|saving|export|exported|exporting|send|sent|sending|share|post|upload|write|copy)$/.test(w))) toks.forEach((t,o)=>{ if(t&&t.t==='arr'&&t.k==='export'){ toks[o]={t:'gone'}; words.forEach((w,j)=>{ if(own[j]===o) kinds[j]='fill'; }); } });
  if(!S&&dimSplit(raw)){ const DW=/^(dim|dimmed|grey|gray|greyed|grayed|faded|fade|sweep|take|pick|picks|as|so|i|can|that|later|after|next|out|rest|others|remaining)$/; words.forEach((w,j)=>{ const o=own[j]; if(DW.test(w)&&o>=0&&toks[o]&&toks[o].t==='unknown'){ toks[o]={t:'gone'}; kinds[j]='fill'; } }); } // dim the rest: read by chain (dimSplit), never left to the image match
  // "the lil kids", "smol kiddos" with no age model: the kids, as "the kids" is (the size word is not a thing to find) (pa-21)
  if(!S) words.forEach((w,j)=>{ const o=own[j], n=own[j+1]; if(/^(little|small|tiny|young|wee)$/.test(w)&&o>=0&&toks[o]&&toks[o].t==='unknown'&&n>=0&&toks[n]&&(toks[n].t==='unknown'&&/^(kids?|children|child|ones|tots|toddlers|babies)$/.test(words[j+1]||'')||toks[n].t==='scope'&&toks[n].k==='age')){ toks[o]={t:'gone'}; kinds[j]='fill'; } });
  if(!S&&followQ(raw)) toks.forEach((t,o)=>{ if(t&&t.t==='unknown'){ toks[o]={t:'gone'}; words.forEach((w,j)=>{ if(own[j]===o) kinds[j]='fill'; }); } }); // answered by followChain, never by the image match
  if(!S&&placeKeep(raw)){ const k=toks.findIndex(t=>t&&t.t==='verb'&&t.k==='keep'); if(k>=0) toks[k]={t:'verb',k:'show',say:'show'}; }
  const st=statement(toks); if(add) st.add=true; if(!S&&words.some((w,j)=>/^(good|great|nice|decent|best)$/.test(w)&&/^(ones?|photos?|shots?|pics?)$/.test(words[j+1]||''))) st.good=true; if(!S&&ctx&&ctx._show&&st.verb&&st.verb.k==='best'&&!st.verb.said) try{ Object.defineProperty(st.verb,'said',{value:'show',enumerable:false}); }catch(_){} if(!S&&/^(how many|how much)$/.test(words.slice(0,2).join(' '))) st.count=true; // a count question (q01)
  if(!S){ const rw=raw.toLowerCase().split(/[^a-z0-9'&\/]+/).filter(Boolean); toks.forEach(t=>{ if(!t||t.t!=='scope'||typeof t.v!=='string'||rw.includes(t.v)) return; const w=rw.find(x=>SHORT[x]===t.v); if(w) try{ Object.defineProperty(t,'typed',{value:w,enumerable:false}); }catch(_){} }); } // "nite" read as night: the word as typed, for a cut in the raw text (askTagQ; motion x02)
  if(!S){ const lw=raw.toLowerCase(); const lw0=lw.replace(/\b(?:all of (?:them|these|those|it)|(?:them|these|those|they) all|all (?:these|those|them))\b/g,' '); /* "them all" names what is on screen, never the shoot by itself */ try{ Object.defineProperty(st,'allSaid',{value:/\b(?:all|everything|every (?:one|photo|shot|pic|picture|frame|image)s?|the whole (?:shoot|lot|thing|card|folder))\b/.test(lw0),enumerable:false}); Object.defineProperty(st,'deixis',{value:/\b(?:this|it|this one|that one|that|these|those|them|they)\b/.test(lw),enumerable:false}); }catch(_){} } // what a decision names: all said, or what is in hand (live-check 2a3e6d11: an ask that names nothing never decides the whole shoot)
  // soft bursts, which bursts are soft, the soft stacks: the burst's own verdict (softStack), not each photo's focus (soft-41)
  if(!S&&words.some(w=>/^(bursts?|stacks?|sequences?)$/.test(w))){ const k=st.scope.findIndex(c=>c.k==='is'&&(c.v==='soft'||c.v==='sharp')&&!c.or); if(k>=0){ const c=st.scope[k]; st.scope.splice(k,1,{k:'softStack',v:(c.v==='sharp')===!!c.not,not:false}); st.unknown=st.unknown.filter(w=>!/^(stacks?|sequences?)$/.test(w)); words.forEach((w,j)=>{ if(/^(stacks?|sequences?)$/.test(w)&&kinds[j]==='unknown') kinds[j]='scope'; }); if(st.arr&&st.arr.each===true&&(!st.verb||st.verb.k==='show')){ delete st.arr.each; if(!Object.keys(st.arr).length) delete st.arr; } } }
  // those / these / them: what is on screen, even with a filter said ("those but only the sharp ones" narrows, never widens: ask-ship as25); "them all" is all of them, not everything (as34)
  if(!S&&ctx&&ctx.view&&!st.ref&&!add&&st.scope.length&&(!st.verb||st.verb.k==='show')&&!/\b(?:too|also|as well|plus|or)\b/.test(raw.toLowerCase())){ const AT=['is','has','ppl','face','gaze','smile','focus','sig','light','col','flash','iso','exp','fnum','fl','eyes','hi','sky','expo','motion','cut','crush','age']; /* what a photo shows or measures; never the shoot's own state (seen, kept, rejected, stars): "anything I missed?" is the whole shoot (live91 hard-10) */
    if(words.some(w=>/^(only|just)$/.test(w))||(words.filter(w=>!/^(the|ones?|photos?|shots?|pics?|with|a|an)$/.test(w)).length<=3&&st.scope.every(c=>AT.includes(c.k)))) st.ref=true; } // a follow-up narrows what is on screen ("blurry ones" → "people only" → "eyes closed"), unless it says too / also (live91 hard-23)
  if(!S&&words.some((w,j)=>/^(those|these|them)$/.test(w)&&kinds[j]==='fill')){ st.ref=true; const k=st.scope.findIndex(c=>c.k==='where'&&c.v==='all'&&!c.not); if(k>=0) st.scope.splice(k,1); }
  if(!S){ const k=st.scope.findIndex(c=>c.k==='where'&&c.v==='all'&&!c.not); if(k>=0&&st.scope.some(c=>c.k!=='where'&&!c.not)) st.scope.splice(k,1); } // keep all night shots: all is how many, the night shots are who
  if(!S&&words.some(w=>/^(all|every|everything)$/.test(w))) st.bulk=true; // a change to all of a set leaves the opposite hand decisions as they are (as44, as45)
  return {toks,tail,st,words,kinds,own};
}
// the text as typed, cut at its spaces, each word with its kind (parse's kinds); 'plain' when the words do not line up one to one
function paint(text,ctx){ const raw=String(text||''), P=parse(raw,ctx), parts=raw.split(/(\s+)/).filter(s=>s!==''), ws=parts.filter(s=>/\S/.test(s)), clean=ws.map(s=>s.toLowerCase().replace(/[,;.!?]+$/,''));
  const ok=clean.length===P.words.length&&clean.every((w,i)=>w===P.words[i]); let n=0; return parts.map(s=>/\S/.test(s)?{s,k:ok?P.kinds[n++]:'plain'}:{s,k:'space'}); }
// "keep penguins up top", "keep them separate": where they go, never a decision on them. A keep that chooses ("keep the best 2 on top",
// "keep the penguins and put them on top") stays a keep.
const PLACE_KEEP=/\bkeep(?:ing)?\s+(?:(?!(?:and|then|but|put|best|\d+|sharpest|each|every)\b)[^\s.,;!?]+\s+){1,6}?(?:up top|up front|on top|(?:at|to|near) the (?:top|bottom)|separate(?:d|ly)?|sep[ae]rate|apart|together|above)\b/i;
function placeKeep(text){ return PLACE_KEEP.test(String(text||'')); }
function statement(toks){
  const scope=[],unknown=[],arr={}; let verb=null, sg=null;
  for(const t of toks){
    if(t.t==='scope'&&t.band===2){ const B=arr.bands||(arr.bands={first:true,say:'split'}), O=B.other||(B.other=[]); O.push({k:t.k,v:t.v,not:!!t.not}); continue; }
    if(t.t==='scope'){ if(!scope.some(s=>s.k===t.k&&s.v===t.v&&s.not===!!t.not)) scope.push(t.or?{k:t.k,v:t.v,not:!!t.not,or:true}:{k:t.k,v:t.v,not:!!t.not}); }
    else if(t.t==='verb'){ const v={k:t.k}; if(t.v!==undefined) v.v=t.v; if(t.rej) v.rej=true;
      if(t.k==='best') v.n=t.n==null?(t.one?1:null):t.n; if(t.k==='group') v.by=t.by||null;
      if(t.k==='look'){ v.key=t.key; v.dir=t.dir; v.amount=t.n==null?null:t.n; }
      // a grouping said beside a verb that does something (best 10 … by similar) is a canvas step, not the verb
      if(v.k==='group'&&verb&&verb.k!=='show'&&verb.k!=='group'){ if(v.by) arr.groupBy=v.by; continue; }
      if(verb&&verb.k==='group'&&v.k!=='show'&&v.k!=='group'){ if(verb.by) arr.groupBy=verb.by; verb=v; continue; }
      if(!verb||verb.k==='show'||t.k!=='show') verb=v; } // "show" never replaces a verb that changes something
    else if(t.t==='arr'&&t.cv){ const C=arr.canvas||(arr.canvas=[]), L=C[C.length-1]; if(t.k==='zoom'&&typeof t.v==='number'&&L&&L.k==='zoom'&&typeof L.v==='number') L.v+=t.v; else C.push({k:t.k,v:t.v===undefined?null:t.v}); } // the canvas's moves, in the order said: bigger bigger is two steps
    else if(t.t==='arr'){ if(t.k==='each') arr.each=t.v==='row'?'row':true; else if(t.k==='group') arr.groupBy=t.v; else if(t.k==='order') arr.orderBy=t.v==null?null:t.v; else if(t.k==='mark') arr.mark=t.v; else if(t.k==='rate') arr.rate=t.v; else if(t.k==='label') arr.label=t.v; else if(t.k==='mode') arr.mode=t.v; else if(t.k==='lock') arr.lock=t.v; else if(t.k==='tie') arr.tie=true; else if(t.k==='edge') arr.edge=t.v; else if(t.k==='bands') arr.bands=Object.assign({},t.v,arr.bands&&arr.bands.other?{other:arr.bands.other}:{}); else if(t.k==='view') arr.view=t.v; else if(t.k==='bv'){ const B=arr.bv||(arr.bv=[]); if(!B.includes(t.v)) B.push(t.v); } }
    else if(t.t==='sig'){ if(t.steps) sg={steps:t.steps,terms:t.terms,q:t.q}; }
    else if(t.t==='gone'){} // a word taken back (even if …)
    else unknown.push(t.w);
  }
  { const narrow=scope.some(c=>c.k==='hi'&&!c.not&&c.v!=='blown'); if(narrow) for(let k=scope.length-1;k>=0;k--) if(scope[k].k==='hi'&&!scope[k].not&&scope[k].v==='blown'){ const was=scope[k]; scope.splice(k,1); if(!was.or&&scope[k]&&scope[k].or) delete scope[k].or; } } // blown but fixable is fixable
  if(arr.rate>0&&!scope.length&&(!verb||verb.k==='show')&&!('label' in arr)){ scope.push({k:'stars',v:arr.rate,say:arr.rate+' star'+(arr.rate===1?'':'s')}); delete arr.rate; } // "show me the 5 stars", "5 stars" with nothing named: the photos with five stars (never "on which photos?")
  if(sg&&('orderBy' in arr)&&(arr.orderBy==null||sg.steps.some(x=>x.op==='order'&&!x.within))) delete arr.orderBy; // sort by focal length: SIG's order
  if(!S&&verb&&verb.k==='keep'&&(arr.each===true||arr.bv)){ verb={k:'best',n:null}; arr.each=true; }
  if(!S&&verb&&verb.k==='best'&&verb.n!=null&&!toks.some(t=>t.t==='verb'&&t.k==='keep')&&toks.some(t=>t.t==='verb'&&t.k==='show')){ try{ Object.defineProperty(verb,'said',{value:'show',enumerable:false}); }catch(_){} if(!('orderBy' in arr)&&!arr.view) arr.orderBy='sharp'; } // "show me the best 10": the ten, best first; never a keep the ask didn't name (live91)
  if(!S&&verb&&verb.k==='best'&&toks.some(t=>t.t==='verb'&&t.k==='keep')) try{ Object.defineProperty(verb,'said',{value:'keep',enumerable:false}); }catch(_){} // a keep the ask names, beside a view ("keep the best two, side by side"): still a keep // keep the bursts: the best of each burst, never every frame (live-check grouping)
  const A2={}; for(const k of ['each','edge','groupBy','orderBy','tie','mark','mode','lock','canvas','view','bv','rate','label','bands']) if(k in arr) A2[k]=arr[k]; // one key order, so a statement reads back equal
  if(A2.each&&verb&&verb.k==='best'&&verb.n===1) verb.n=null;
  if(verb&&verb.k==='best'&&verb.n==null&&!A2.each){ verb={k:'show'}; if(!('orderBy' in A2)) A2.orderBy='sharp'; } // best takes for the bund: those, best first // the best one of each burst is one per burst, not one in all
  if((!verb||verb.k==='show')&&A2.groupBy){ verb={k:'group',by:A2.groupBy}; delete A2.groupBy; } // "no two alike" alone is the grouping itself
  const has=Object.keys(A2).length>0;
  if(!verb&&(scope.length||has||sg)) verb={k:'show'};
  const out=has?{scope,verb,unknown,arr:A2}:{scope,verb,unknown}; if(sg) out.sig=sg; return out;
}

// ---- statement → photos --------------------------------------------------------------------------
const hour=it=>new Date(it.date).getHours();
const PART={morning:'05:00–11:00',midday:'11:00–15:00',afternoon:'15:00–18:00',evening:'18:00–21:00',night:'21:00–05:00'};
const DARK=0.12;
// is the camera's clock off? Most dark photos at day hours says so: their hours (10th to 90th percentile), else null
function clockOff(items){ const L=items.filter(it=>it.date&&it.lum!=null), D=L.filter(it=>it.lum<DARK); if(D.length<5||D.length<0.3*L.length) return null;
  const hs=D.map(hour).sort((a,b)=>a-b), late=hs.filter(h=>h>=18||h<6).length; if(late>=0.3*hs.length) return null;
  const q=f=>hs[Math.min(hs.length-1,Math.floor(f*hs.length))], p2=n=>String(n).padStart(2,'0'); return p2(q(0.1))+':00–'+p2(q(0.9)+1)+':00'; }
// The shoot's dusk (minutes into the day): outdoor photos (a sky, or Vision's outdoor) bright, then from one on all of them dim, by the camera's clock.
// Golden hour is the hour before it, blue hour the half hour around and after it. No such turn in the shoot: the date's sunset at mid-latitudes
// (no GPS in the files), said as such. {at, by: 'light'|'date', light?: the first dim photo's time}
const SUNSET=[1020,1060,1150,1180,1210,1230,1230,1200,1155,1110,1010,995]; // 17:00 … by month, daylight time where it applies, 40° N
function duskOf(items){ const O=items.filter(it=>it.date&&it.lum!=null&&Array.isArray(it.tags)&&(it.tags.includes('outdoor')||it.tags.includes('sky')||it.sky===true)).sort((a,b)=>a.date-b.date), mn=it=>{ const d=new Date(it.date); return d.getHours()*60+d.getMinutes(); };
  const D=items.find(it=>it.date); if(!D) return null; const near=SUNSET[new Date(D.date).getMonth()]+20; // civil dusk ≈ 20 min after sunset
  for(let k=1;k<O.length;k++){ if(mn(O[k])<15*60) continue; if(O.slice(k).every(it=>it.lum<0.22)&&O.slice(0,k).some(it=>it.lum>=0.3)) return Math.abs(mn(O[k])-near)<=90?{at:mn(O[k]),by:'light'}:{at:near,by:'date'}; } // the light going is dusk only near the season's dusk (a dark street at 22:00 in November is not)
  return {at:near,by:'date'}; }
const LIGHTW={golden:[-70,-5],blue:[-10,20]};
const lightSpan=(ctx,v)=>ctx&&ctx.dusk?[ctx.dusk.at+LIGHTW[v][0],ctx.dusk.at+LIGHTW[v][1]]:null;
// a photo's number for a ranking (rank by smiles, sort by iso, most people first); null: not measured, it goes last
const RANK={smile:it=>it.face?it.face.smile!=null?it.face.smile:null:it.face===false?-1:null,faces:it=>it.faces!=null?it.faces:null,iso:it=>it.iso!=null?it.iso:null,fl:it=>it.fl!=null?it.fl:null,
  fnum:it=>it.fnum!=null?it.fnum:null,exp:it=>it.exp!=null?it.exp:null,light:it=>it.lum!=null?it.lum:null,warm:it=>it.col&&it.col.w!=null?it.col.w:it.warm!=null?it.warm:null,
  camera:it=>it.face?it.face.yaw!=null?-Math.abs(it.face.yaw):null:it.face===false?-999:null,eyes:it=>it.face&&it.face.eyes!=null?it.face.eyes:it.shut!=null?(it.shut?0:0.3):null,close:it=>it.face?it.face.a:it.face===false?0:null};
const RANKSAY={sharp:'focus',smile:'smiles',faces:'people',iso:'ISO',fl:'focal length',fnum:'aperture',exp:'shutter',light:'brightness',warm:'warmth',camera:'eye contact',eyes:'open eyes',close:'face size'};
const rank=(it,by)=>RANK[by]?RANK[by](it):typeof by==='string'&&by.slice(0,4)==='sig:'?SIG.rankOf(it,by):null; // sig:<signal>:<dir>:<basis>: an attribute order (SIG)
const dateOf=(ctx,n)=>{ const d=new Date(ctx.day0+(n-1)*DAY+DAY/2); return d.getDate()+' '+WORDS.months[d.getMonth()]; };
// a word read in a photo (Vision's text, lower case) as the word said: in it, or close enough for a sign read badly.
// Lit and stylised signs come back with letters lost or swapped ("goodfellas" read "ooddfellas", "ooddielas"):
// a word of 5+ letters may be off by a quarter of its letters, and one of 6+ may keep 7 in 10 of its letters in order
const fold=w=>String(w).normalize('NFD').replace(/[\u0300-\u036f]/g,''); // "coddíelas" is read as "coddielas"
// every word read in the shoot that stands for the word said: the ones close to it, and (6+ letters) the ones close to those,
// since one sign read in two frames comes back two ways ("goddfellas", "coddíelas") and only one of them may be close enough
function readSet(ctx,v){ if(!ctx||!ctx.read) return null; const C=ctx._read||(ctx._read=new Map()); if(C.has(v)) return C.get(v);
  const all=ctx.read.map(fold), near=new Set(all.filter(w=>readAs(w,v)));
  if(v.length>=6) for(const x of [...near]) if(x.length>=6&&!x.includes(v)) for(const w of all) if(!near.has(w)&&readAs(w,x)) near.add(w);
  C.set(v,near); return near; }
function readAs(w,v){ if(w.includes(v)) return true; const n=v.length; if(n<5||Math.abs(w.length-n)>n/2) return false;
  let p=[...Array(w.length+1).keys()]; for(let i=1;i<=n;i++){ const c=[i]; for(let j=1;j<=w.length;j++) c[j]=Math.min(p[j]+1,c[j-1]+1,p[j-1]+(v[i-1]===w[j-1]?0:1)); p=c; } if(p[w.length]<=Math.floor(n/4)) return true;
  if(n<6) return false; let q=new Array(w.length+1).fill(0); for(let i=1;i<=n;i++){ const c=[0]; for(let j=1;j<=w.length;j++) c[j]=v[i-1]===w[j-1]?q[j-1]+1:Math.max(q[j],c[j-1]); q=c; }
  return q[w.length]/Math.max(n,w.length)>=0.7; }
// ---- what a photo measures, judged ---------------------------------------------------------------
// judge(g): lumina.signals for one photo → the verdicts the ask line and the canvas's tile words share. Cuts from the owner's
// 150 labelled photos where they exist (LookSignalQuery.swift, 2026-11-30): focus behind = the subject (3 % of the frame or more)
// holds under 0.02 of the crisp detail (precision 0.80, recall 0.91), and is not sharp itself: no missed focus of those labels reads 0.70 or more, while a
// lake under mountains at 0.85 was called missed (Death Valley, 2026-12-14). Highlights: white under 1 % of the frame is none; else by
// what the sensor holds (LookSensor): there, rebuild (one or two colours clipped) or gone. Sky: first guesses, not fitted. Eyes
// shut under 0.15. Soft is not solved (0.50 / 0.45 on the labels): s is kept for ranking and the old soft word, hedged.
// A verdict is null when the photo can't tell: no subject of size, no face, white with no RAW read, nothing measured.
const JUDGE={liftFrom:0.5,cleanIso:3200,subjectFrom:0.03,behindPeak:0.02,behindSharp:0.7,whiteFrom:0.01,goneFrame:0.02,goneOfWhite:0.5,thereOfWhite:0.6,skyFrom:0.03,skyWhite:0.5,skyDark:-3,skyBlue:0.4,skyWarm:0.08,skyColour:0.1,shut:0.15,soft:0.5,cutFrom:0.1};
function judge(g){
  if(!g||typeof g!=='object'||!g.frame||typeof g.frame!=='object') return null;
  const num=v=>typeof v==='number'&&isFinite(v), T=(Array.isArray(g.things)?g.things:[]).filter(t=>t&&typeof t==='object'), F=g.frame, has=t=>num(t.sharp);
  const face=T.filter(t=>t.kind==='face'&&has(t)&&(t.area||0)>=0.004).sort((a,b)=>(b.area||0)-(a.area||0))[0]||null, B=T.filter(t=>['subject','person','animal','object'].includes(t.kind)&&has(t)&&(t.area||0)>=0.02).sort((a,b)=>(b.kind==='subject')-(a.kind==='subject')||(b.area||0)-(a.area||0));
  const body=(face&&face.of&&B.find(t=>t.id===face.of))||B[0]||null, m=face||body||F, at=body||face;
  const sub=T.find(t=>t.id==='subject'&&num(t.area)&&t.area>=JUDGE.subjectFrom&&has(t))||null;
  const focus=sub&&num(sub.peak)?(sub.peak<JUDGE.behindPeak&&sub.sharp<JUDGE.behindSharp?'behind':'on'):null;
  const white=num(F.high)?F.high:null, b=F.blown&&typeof F.blown==='object'?F.blown:null;
  const hi=white==null?null:white<JUDGE.whiteFrom?'none':!b||!num(b.gone)?null:(b.gone>=JUDGE.goneFrame||b.gone>=JUDGE.goneOfWhite*white)?'gone':(num(b.there)&&b.there>=JUDGE.thereOfWhite*white)?'there':'rebuild';
  const sk=T.filter(t=>t.kind==='sky'&&num(t.area)).sort((a,b)=>b.area-a.area)[0]||null;
  const sky=!('blue' in F)?null:!sk||sk.area<JUDGE.skyFrom?'none':(sk.high||0)>=JUDGE.skyWhite?'white':(sk.exposure||0)<JUDGE.skyDark?'dark':(sk.blue||0)>=JUDGE.skyBlue?'blue':((sk.warmth||0)>=JUDGE.skyWarm&&(sk.colour||0)>=JUDGE.skyColour)?'warm':'grey';
  const eyes=face&&num(face.eyes)?face.eyes:null;
  // cut off is a body's word (a person or an animal) on the frame's side or top; a subject mask on the bottom edge alone is standing on it, not cut (a tower was called cut off, 2026-12-02)
  const cut=body&&(body.kind==='person'||body.kind==='animal')&&num(body.cut)&&Array.isArray(body.edges)&&body.edges.some(e=>e==='left'||e==='top'||e==='right')?body.cut:null;
  // exposure (signals v3, exposure-lift 2026-12-02: wants a lift P 0.77 / R 0.59 held out; lift ±0.4 stops): ok under half a stop; lift when the RAW lifts it
  // at ISO × 2^lift ≤ 3200 cleanly; grain past it: the grain shows but you keep it (your 30 labels: P 0.84 / R 0.80; you kept lifts past ISO 90 000,
  // so grain is a note, never a fault); null without the ISO or the measure
  const lift=num(g.lift)?g.lift:null, liftIso=num(g.liftIso)?g.liftIso:null;
  const expo=lift==null?null:lift<JUDGE.liftFrom?'ok':liftIso==null?null:liftIso<=JUDGE.cleanIso?'lift':'grain';
  return {lift,liftIso,expo,s:has(m)?m.sharp:null,what:face?'face':body?(body.kind==='animal'&&body.label?String(body.label):'subject'):'',lead:at&&num(at.lead)?at.lead:null,exp:num(m.exposure)?m.exposure:null,high:num(m.high)?m.high:0,cut,cutOff:cut==null?(body?false:null):cut>=JUDGE.cutFrom,eyes,
    focus,hi,sky,shut:eyes==null?null:eyes<JUDGE.shut};
}
// the words a tile shows for a judged photo (the canvas's focus mark) and the words the line finds by: one list, one source
function judgeWords(j){ if(!j) return []; const W=[];
  if(j.focus==='behind') W.push({t:'focus missed'}); else if(j.s!=null&&j.s<JUDGE.soft) W.push({t:(j.what?j.what+' ':'')+'soft'}); else if(j.s!=null) W.push({t:j.focus==='on'?'in focus':'sharp',on:true});
  if(j.shut) W.push({t:'eyes shut'});
  if(j.expo==='lift') W.push({t:'lift '+j.lift.toFixed(1)}); else if(j.expo==='grain') W.push({t:'lift '+j.lift.toFixed(1)+', grain'});
  if(j.hi==='gone') W.push({t:'blown'}); else if(j.hi==='there'||j.hi==='rebuild') W.push({t:'blown, fixable'});
  return W; }
// the first pass's pick: in each row the photo with the best score, never one with a flaw that can't be fixed (focus missed, highlights gone, eyes shut);
// a row with nothing but those gets no pick ("all duds"). A photo not measured yet scores on the page's own sharpness.
// Focus first (owner, 2026-12-02): the pick is the highest focus number the tiles show (round(sharp × 100)); fixable flaws only break a tie
function pickScore(it){ if(!it) return null; if(it.focus==='behind'||it.hi==='gone'||it.shut===true) return null;
  const s=it.subSharp!=null?it.subSharp:it.sharp!=null?it.sharp:0.3;
  return Math.round(s*100)+(it.focus==='on'?0.004:0)-(it.hi==='rebuild'?0.003:it.hi==='there'?0.001:0)-(it.expo==='lift'||it.expo==='grain'?0.002:0); } /* grain is a note, not a fault */
function propose(items,by){ const key=by==='alike'?(it=>it.alike!=null?it.alike:it.stack!=null?it.stack:'r'+it.row):(it=>it.row), best=new Map(), dud=new Set(), seen=new Set();
  for(const it of items){ const k=key(it); seen.add(k); const v=pickScore(it); if(v==null) continue; const b=best.get(k); if(!b||v>b.v) best.set(k,{id:it.id,v}); }
  for(const k of seen) if(!best.has(k)) dud.add(k);
  return {ids:[...best.values()].map(x=>x.id),rows:seen.size,duds:dud.size}; }
// a quality test answers true, false, or null (can't tell): null never matches, and a "not" never takes it either
const Q3=(v,f)=>v==null?null:f(v);
// colour: the 30° hue bins of col.h (0 = red around 0°), a colour said = that share of the frame or more; ranked warmth = the mean red minus blue (col.w)
const COL={hue:{red:[0],orange:[1],yellow:[2],green:[3,4,5],blue:[7,8],purple:[9,10],pink:[11]},share:0.06,tones:0.2,vivid:0.35,muted:0.05}; // tones: warm = reds, oranges and yellows that much of the frame and more than greens and blues (cool the other way round)
const FACE={camera:20,away:30,smile:0.6,close:0.05}; // degrees of yaw for at the camera / away, the Mac's smile number, the share of the frame a close-up's face takes
const TEST={
  seen:(it,v)=>it.seen==null?null:!!it.seen===v,
  rowkept:(it,v,ctx)=>it.row==null?null:!!(ctx.keptRows&&ctx.keptRows.has(it.row))===v,
  kind:(it,v)=>v==='photo'?it.kind!=='video':v==='phone'?/iphone|pixel|galaxy|phone/i.test(it.body||''):it.kind===v,
  state:(it,v)=>it.state===v,
  copy:(it,v)=>v==='ok'?it.copy!=='bad':it.copy==='bad',
  day:(it,v,ctx)=>dayOf(it,ctx)===v,
  part:(it,v,ctx)=>{ if(v==='night'&&ctx&&ctx.nightDark) return (it.lum!=null&&it.lum<DARK)||(Array.isArray(it.tags)&&it.tags.includes('night sky')); // the camera's clock is off: night is what looks like night
    if(!it.date) return false; const h=hour(it); return v==='morning'?h>=5&&h<11:v==='midday'?h>=11&&h<15:v==='afternoon'?h>=15&&h<18:v==='evening'?h>=18&&h<21:h>=21||h<5; },
  body:(it,v)=>it.body===v, lens:(it,v)=>it.lens===v, src:(it,v)=>it.src===v,
  keep:(it,v)=>!!it.kept===v,
  stars:(it,v)=>v==='any'?(it.stars||0)>0:(it.stars||0)===v,
  rest:(it,v,ctx)=>!!(ctx&&ctx.rest&&ctx.rest.has(it.id)), // the photos a step before left out (chain)
  where:(it,v,ctx)=>{ const c=ctx.cursor||{}; return v==='all'?true:v==='row'?c.row!=null&&it.row===c.row:v==='stack'?c.stack!=null&&it.stack===c.stack:!!ctx.selection&&[...ctx.selection].includes(it.id); },
  has:(it,v)=>v==='words'?Array.isArray(it.text)&&it.text.length>0:it[v]===true,
  who:(it,v)=>!!(it.who&&it.who[v]), // that person (or the couple, or a side's family) in the photo, sure or maybe (LuminaAsk.whoTiers); the page shows the rest below
  age:(it,v)=>!!(it.ageTier&&it.ageTier[v]), // a face of that age in the photo, sure or maybe (LuminaAsk.cohort); the page shows the rest below, never hides it
  tag:(it,v)=>Array.isArray(it.tags)&&it.tags.includes(v),
  focus:(it,v)=>Q3(it.focus,f=>f===v),
  hi:(it,v)=>Q3(it.hi,h=>v==='blown'?h!=='none':v==='fixable'?h==='there'||h==='rebuild':h===v),
  sky:(it,v)=>Q3(it.skyV,k=>k==='none'?null:k===v), // a photo with no sky of size can't say what its sky is
  eyes:(it,v)=>Q3(it.shut,x=>v==='shut'?x:!x),
  cut:(it,v)=>Q3(it.cutOff,x=>v==='off'?x:!x), // a person or animal running into the frame's side or top (the judged body; a tower is never cut off by its own ground)
  expo:(it,v)=>Q3(it.expo,x=>v==='lift'?x==='lift'||x==='grain':v==='clean'?x==='lift':x===v), // needs a lift: every frame that wants one, grain or not; clean lift: without grain
  than:(it,v,ctx)=>{ const M=(ctx&&ctx.med)||{}, f=v==='dark'||v==='bright'?'lum':v==='sharp'||v==='soft'?'sharp':'date', x=it[f], m=M[f]; if(x==null||m==null) return null; return v==='dark'||v==='soft'||v==='time'?x<m:x>m; }, // past the shoot's median
  dec:(it,v,ctx)=>v==='none'?!it.mark&&!it.kept:v==='out'&&ctx&&!ctx.anyOut?ctx.anyKept!==false&&!it.kept:it.mark===v, /* nothing kept and nothing marked out: nothing is rejected (7304953e as21: every photo was "rejected") */ // rejects: marked out; a shoot where nothing is marked out (keeps only): the ones not kept
  ppl:(it,v)=>it.faces==null?null:it.faces>=v[0]&&it.faces<=v[1],
  gaze:(it,v)=>TEST.face(it,v), smile:(it,v)=>TEST.face(it,v), // where the largest face looks and whether it smiles: two chips, and together (looking at the camera and smiling)
  face:(it,v)=>{ const f=it.face; if(f===false) return v==='nosmile'?false:false; if(f==null) return null; // the largest face of size: where it looks, its smile, its size
    if(v==='camera') return f.yaw==null?null:Math.abs(f.yaw)<=FACE.camera; if(v==='away') return f.yaw==null?null:Math.abs(f.yaw)>FACE.away;
    if(v==='smile'||v==='nosmile') return f.smile==null?null:(f.smile>=FACE.smile)===(v==='smile'); if(v==='close') return f.a>=FACE.close; return false; },
  light:(it,v,ctx)=>{ const w=lightSpan(ctx,v); if(!w||!it.date) return false; const d=new Date(it.date), m=d.getHours()*60+d.getMinutes(); return m>=w[0]&&m<w[1]; },
  fl:(it,v)=>it.fl==null?null:it.fl>=v[0]&&it.fl<=v[1],
  fnum:(it,v)=>{ if(it.fnum==null) return null; if(v==='open'){ const m=/F\s?(\d+(?:\.\d+)?)/i.exec(it.lens||''); return m?it.fnum<=+m[1]+0.05:it.fnum<=2; } return it.fnum>=v[0]&&it.fnum<=v[1]; }, // wide open: the lens's own widest (its name says F1.8), else f/2 or wider
  exp:(it,v)=>it.exp==null?null:it.exp>=v[0]&&it.exp<=v[1],
  iso:(it,v)=>it.iso==null?null:it.iso>=v[0]&&it.iso<=v[1],
  col:(it,v)=>{ const c=it.col; if(!c||!Array.isArray(c.h)) return null; const h=c.h, sum=a=>a.reduce((x,i)=>x+(h[i]||0),0), all=sum([0,1,2,3,4,5,6,7,8,9,10,11]);
    const wm=sum([0,1,2]), cl=sum([6,7,8]), gr=sum([3,4,5]); if(v==='warm') return wm>=COL.tones&&wm>cl+gr; if(v==='cool') return cl>=COL.tones&&cl>wm; if(v==='vivid') return all>=COL.vivid; if(v==='muted') return all<COL.muted;
    return COL.hue[v]?sum(COL.hue[v])>=COL.share:false; },
  flash:(it,v)=>it.flash==null?null:!!it.flash===v,
  time:(it,v)=>{ if(!it.date) return false; const d=new Date(it.date), m=d.getHours()*60+d.getMinutes(); return m>=v[0]&&m<v[1]; },
  text:(it,v,ctx)=>{ if(!Array.isArray(it.text)) return false; if(v==='*') return it.text.length>0; const R=readSet(ctx,v); return R?it.text.some(w=>R.has(fold(w))):it.text.some(w=>readAs(fold(w),v)); },
  softStack:(it,v)=>v?!!it.softStack:it.inStack===true&&!it.softStack, // false: a frame of a burst that is not soft (a photo on its own is neither) // a frame of a burst the core calls soft (its sharpest frame under the shoot's p10: askItems' softStack)
  is:(it,v,ctx)=>v==='dark'?it.lum!=null&&it.lum<DARK:v==='bright'?it.lum!=null&&it.lum>=0.35:v==='retake'?it.retake===true||(it.retake==null&&it.inStack===true):v==='tall'?it.tall===true:v==='wide'?it.tall===false:it.subSharp!=null?(v==='sharp'?it.subSharp>=JUDGE.soft:it.subSharp<JUDGE.soft):it.sharp==null?false:v==='sharp'?it.sharp>=ctx.sharpAt:it.sharp<ctx.sharpAt
};
if(S&&S.test) Object.assign(TEST,S.test);
// chips of one kind are "or", different kinds are "and", a "not" chip removes (the Ingest ask bar's rule); a chip said with "or" joins the one before it
function matches(it,scope,ctx){
  const by={}; let key=''; for(const c of scope){ if(!c.or) key=c.k+(c.not?'!':''); (by[key] ||= []).push(c); }
  for(const k in by){ const neg=k.endsWith('!'), r=by[k].map(c=>TEST[c.k](it,c.v,ctx)), yes=r.some(x=>x===true); if(neg?(yes||(r.includes(null)&&!(k==='eyes!'&&by[k].every(c=>c.v==='shut')))):!yes) return false; } // not eyes shut: a frame with no eyes read (no face, not yet read) has none shut (live91 hard-20)
  return true;
}
const SAY={kind:{photo:'photos',video:'clips',raw:'RAW',jpeg:'JPEG',phone:'phone'},state:{new:'new',here:'already here',unread:'unreadable'},copy:{ok:'copied',bad:'not copied'},
  softStack:{true:'soft bursts',false:'bursts not soft'},keep:{true:'kept',false:'not kept'},stars:{any:'starred',1:'1 star',2:'2 stars',3:'3 stars',4:'4 stars',5:'5 stars'},than:{dark:'darker',bright:'brighter',sharp:'sharper',soft:'softer',newest:'newer',time:'older'},seen:{false:'not seen yet',true:'seen'},rowkept:{false:'rows with nothing kept',true:'rows with a keeper'},rest:{true:'the rest'},where:{row:'this row',stack:'this stack',selection:'selected',all:'everything'},has:{sky:'with sky',people:'with people',words:'with words'},age:{older:'older relatives',senior:'grandparents',child:'the kids',young:'younger folks'},who:{bride:'the bride',groom:'the groom',couple:'the couple','bride-family':"the bride's family",'groom-family':"the groom's family"},is:{sharp:'sharp',soft:'soft',retake:'retakes',dark:'dark',bright:'bright',tall:'vertical',wide:'horizontal'},
  focus:{on:'in focus',behind:'focus missed'},hi:{blown:'blown',fixable:'blown, fixable',gone:'blown, gone'},sky:{blue:'blue sky',grey:'grey sky',white:'white sky',warm:'warm sky',dark:'dark sky'},eyes:{shut:'eyes shut',open:'eyes open'},cut:{off:'cut off'},expo:{lift:'needs a lift',clean:'clean lift',grain:'lift with grain',ok:'well exposed'},
  dec:{out:'rejected',maybe:'maybes',none:'undecided'},face:{close:'close-ups'},gaze:{camera:'looking at the camera',away:'looking away'},smile:{smile:'smiling',nosmile:'not smiling'},light:{golden:'golden hour',blue:'blue hour'},flash:{true:'flash',false:'no flash'},
  col:{red:'red',orange:'orange',yellow:'yellow',green:'green',blue:'blue',purple:'purple',pink:'pink',warm:'warm tones',cool:'cool tones',vivid:'colourful',muted:'muted colours'}};
if(S&&S.say) Object.assign(SAY,S.say);
// how many photos can't say for a quality chip (null), so "none in focus" is never read as "all out of focus"
function cantTell(it,scope,ctx){ return scope.some(c=>QK.includes(c.k)&&TEST[c.k](it,c.v,ctx)===null); }
const QK=S&&S.qk||['focus','hi','sky','eyes','expo','cut','face','gaze','smile'], WHY={gaze:'faces not measured yet',smile:'no smile measured yet',focus:'no subject of size',hi:'white, but the RAW was not read',sky:'no sky of size',eyes:'no face',expo:'no ISO in the file',cut:'no person or animal of size',face:'faces not measured yet'};
// of the photos the rest of the scope finds, how many each quality chip can't judge: [[chip, n], …]
function unknowns(st,items,ctx){ const rest=st.scope.filter(c=>!QK.includes(c.k)), base=items.filter(it=>matches(it,rest,ctx)), out=[];
  for(const c of st.scope) if(QK.includes(c.k)){ const u=base.filter(it=>TEST[c.k](it,c.v,ctx)===null), wait=u.filter(it=>!it.sig).length; if(u.length) out.push([c,u.length-wait,wait]); }
  return out; }
const cantSay=U=>{ const wait=Math.max(0,...U.map(x=>x[2])), says=U.filter(x=>x[1]).map(([c,n])=>n+' can’t tell ('+WHY[c.k]+')'); return says.concat(wait?[wait+' not measured yet']:[]).join(' · '); };
const top=v=>v>=1e9, fx=n=>String(+n.toFixed(1)), shut=s=>s>=1?fx(s)+' s':'1/'+Math.round(1/s);
function camSay(c){ const v=c.v; if(!Array.isArray(v)) return c.k==='fnum'&&v==='open'?'wide open':null; const [a,b]=v;
  if(c.k==='ppl') return a===b?(a===1?'one person':a+' people'):top(b)?(a===4?'groups (4+ people)':a+'+ people'):a<=1?'up to '+b+' people':a+'–'+b+' people';
  if(c.k==='fl') return a===0?(b===28?'wide angle (≤ 28 mm)':'under '+Math.round(b)+' mm'):top(b)?(a===100?'telephoto (≥ 100 mm)':'≥ '+fx(a)+' mm'):b-a<=2?fx((a+b)/2)+' mm':fx(a)+'–'+fx(b)+' mm';
  if(c.k==='fnum') return a===0?'f/'+fx(b)+' or wider':top(b)?'f/'+fx(a)+' or narrower':'f/'+fx((a+b)/2);
  if(c.k==='exp') return top(b)?shut(a)+' or slower':a===0?shut(b)+' or faster':shut((a+b)/2);
  if(c.k==='iso') return top(b)?'ISO '+a+'+':a===0?'ISO '+b+' or lower':a===b?'ISO '+a:'ISO '+a+'–'+b;
  return null; }
function chipText(c){ const x=S&&S.chip?S.chip(c):(['ppl','fl','fnum','exp','iso'].includes(c.k)?camSay(c):null), s=x!=null?x:c.k==='day'?'day '+c.v:c.k==='time'?timeSay(c.v):c.k==='text'?'says “'+c.v+'”':SAY[c.k]?SAY[c.k][String(c.v)]:String(c.v); return (c.or?'or ':'')+(c.not?'not ':'')+s; }
function resolve(st,items,ctx){
  ctx=ctx||context(items);
  const steps=st.scope.map((c,i)=>({k:c.k,v:c.v,not:c.not,text:chipText(c),n:items.filter(it=>matches(it,st.scope.slice(0,i+1),ctx)).length}));
  let set=items.filter(it=>matches(it,st.scope,ctx));
  let sgo=null; if(st.sig){ sgo=sigRun(st.sig,set); const B=new Map(set.map(it=>[it.id,it])); set=sgo.ids.map(id=>B.get(id)).filter(Boolean); steps.push({k:'sig',v:null,not:false,text:sgo.short,n:set.length}); } // attribute words: a band, an order, a count (SIG)
  const E=st.arr&&st.arr.edge; if(E){ const byT=set.filter(it=>it.date).sort((a,b)=>a.date-b.date||a.id-b.id); if(E.min){ const all=items.filter(it=>it.date).map(it=>it.date), t1=Math.max(...all), t0=Math.min(...all), w=E.min*6e4; set=E.end==='first'?byT.filter(it=>it.date<t0+w):byT.filter(it=>it.date>t1-w); } else set=E.end==='first'?byT.slice(0,E.n):byT.slice(-E.n); steps.push({k:'edge',v:E,not:false,text:edgeSay(E),n:set.length}); } // the first photo of the night: by the clock
  // a measured word nobody has measured yet says so; it never quietly matches nothing
  const field=c=>S&&S.field?S.field(c):c.k==='has'?(c.v==='words'?'text':c.v):c.k==='is'?(c.v==='retake'?null:c.v==='dark'||c.v==='bright'?'lum':c.v==='tall'||c.v==='wide'?'tall':'sharp'):c.k==='tag'?'tags':c.k==='text'?'text':c.k==='time'||c.k==='light'?'date':c.k==='age'?'ageTier':c.k==='who'?'who':c.k==='ppl'?'faces':c.k==='face'||c.k==='gaze'||c.k==='smile'?'face':['fl','fnum','exp','iso','flash','col'].includes(c.k)?c.k:QK.includes(c.k)?'sig':null;
  const missing=[...new Set(st.scope.map(field).filter(f=>f&&!items.some(it=>it[f]!=null)))];
  if(st.arr&&st.arr.each==='row'&&(!st.verb||st.verb.k!=='best'||!st.verb.n)){ const P=propose(set), keep=new Set(P.ids); set=set.filter(it=>keep.has(it.id)); steps.push({k:'pick',v:'row',not:false,text:'best of each row',n:set.length}); } // the first pass: one proposed pick per row
  else if(st.verb&&st.verb.k==='best'&&!st.verb.n&&st.arr&&st.arr.each){ const top={}; // the sharpest of each stack; photos on their own are left as they are
    const bu=it=>it.alike!=null?it.alike:it.stack; // alike: the canvas's rows of photos that look alike (measured by the Mac), else the page's stacks
    const hand=new Set(items.filter(it=>it.rmd&&bu(it)!=null).map(bu)); // a stack you set aside by hand (R) stays so: the hand wins over a sweep
    set.forEach(it=>{ const k=bu(it); if(k==null||hand.has(k)) return; const b=top[k]; if(!b||(it.sharp||0)>(b.sharp||0)) top[k]=it; }); set=set.filter(it=>bu(it)!=null&&top[bu(it)]===it); }
  else if(st.verb&&st.verb.k==='best'&&st.verb.n){ const seen=new Set(); // most detail first, one frame per stack
    set=set.slice().sort((a,b)=>(b.sharp||0)-(a.sharp||0)).filter(it=>{ if(it.stack==null) return true; if(seen.has(it.stack)) return false; seen.add(it.stack); return true; }).slice(0,st.verb.n); }
  return sgo?{ids:set.map(it=>it.id),set,steps,missing,sig:sgo}:{ids:set.map(it=>it.id),set,steps,missing};
}

// ---- the canvas's moves, as words: the crumb, the report before the canvas says its own, the phrase back ---------------------------
const tdSay=s=>s==='scene'?'rows by scene':s==='auto'?'breaks follow the zoom':s==='fine'?'finer breaks':s==='coarse'?'coarser breaks':'rows at '+(s>=3600?s/3600+' h':s>=60?s/60+' min':s+' s')+' gaps';
function cvSay(x){ const v=x.v; switch(x.k){ case 'stacks': return v==='open'?'every stack open':'stacks folded'; case 'stack1': return v==='open'?'this stack open':'stack folded';
  case 'zoom': return v==='reset'?'reset zoom':v&&v.per?v.per+' per row':v>0?(v>1?v+' steps ':'')+'bigger':(v<-1?-v+' steps ':'')+'smaller'; case 'breaks': return tdSay(v); case 'goto': return v==null?'go to ?':'go to '+hm(v);
  case 'move': return v&&typeof v==='object'?v.kind+' '+(v.at!=null?hm(v.at):String(v.file||'').toUpperCase()):v==='new'?'a row of their own':v<0?'to the row above':'to the row below'; case 'join': return 'into one stack'; case 'split': return 'out of the stack'; case 'select': return v==='row'?'select this row':v==='rowNext'?'and the row below':v==='rowPrev'?'and the row above':'select';
  case 'photo': return 'large view'; case 'back': return 'back'; case 'done': return 'row done'; case 'export': return 'save · '+({instagram:'Instagram',jpeg:'JPEG',xmp:'sidecars',raw:'RAW copies'}[v]||v); } return x.k; }
// a canvas step as the op the page runs (luminaCanvas.do): ids are the photos it works on when the phrase named some, or a step before found some ("storefronts, open their stacks")
function cvOp(x,ids){ const o={op:x.k}; if(x.k==='zoom'){ if(x.v&&x.v.per) o.per=x.v.per; else o.v=x.v; } else if(x.k==='breaks'){ if(typeof x.v==='number') o.sec=x.v; else if(x.v==='scene') o.sec=0; else o.v=x.v; } else if(x.k==='goto') o.min=x.v; else if(x.k==='export') o.as=x.v; else if(x.k==='move'&&x.v&&typeof x.v==='object') o.to=Object.assign({},x.v); else if(x.v!=null) o.v=x.v;
  if(x.k==='select'&&x.v){ o.row=x.v==='row'?'here':x.v==='rowNext'?'next':'prev'; delete o.v; return o; } /* a row: the cursor's, or one more */
  if(ids&&['stack1','move','join','split','select','photo','export'].includes(x.k)) o.ids=ids.slice(); return o; }
const CVO=['burstGo','burstPick','stacks','stack1','zoom','breaks','goto','move','join','split','select','photo','back','done','export'];

// ---- statement → ordinary edits ------------------------------------------------------------------
// ops: view (which photos show), group (rows by), keep / unkeep (ids), look (ids, key, by: a relative move the Edit step solves per photo).
// undo: the ops that put it back. view and group go back to whatever was there, which the page holds ({restore:true}).
const sg=(n,unit)=>(n>0?'+':'−')+Math.abs(n)+(unit||'');
function edgeSay(E){ return !E?'':E.min?E.end+' '+(E.min%60?E.min+' min':E.min===60?'hour':E.min/60+' hours'):E.end+' '+E.n; }
function plan(st,items,ctx){
  if(S&&S.plan) return S.plan(st,items,ctx||context(items),{resolve,matches,chipText,dayOf,dateOf});
  ctx=ctx||context(items); if(ctx.view&&(!st.scope.length||st.ref)) items=items.filter(it=>ctx.view.has(it.id)); /* those / them: what is on screen, a filter said with them narrows it */ /* nobody said who: the photos on screen */ const no=why=>({ok:false,why,ops:[],undo:[],n:0,report:''}), v=st.verb;
  if(st.unknown.length&&(!v||v.k==='keep'||v.k==='drop'||v.k==='best'||v.k==='look')) return no('"'+st.unknown[0]+'" is not a word it knows');
  if(st.scope.some(c=>c.k==='rest')&&!ctx.rest){ /* never ask back (owner 2026-12-03): with a view, the rest is what it leaves out; with nothing before it, every photo is shown and nothing is decided (live91 pane-long) */
    if(ctx.view&&ctx.view.size&&items.some(it=>!ctx.view.has(it.id))) return plan(st,items,Object.assign({},ctx,{rest:new Set(items.filter(it=>!ctx.view.has(it.id)).map(it=>it.id)),view:null}));
    if(st.verb&&st.verb.k!=='show'){ const ids=items.map(it=>it.id); return {ok:true,why:'',ops:[{op:'view',ids}],undo:[{op:'view',restore:true}],n:ids.length,report:'the rest = every photo (nothing shown before) · '+ids.length+' photos · nothing changed'}; }
    st=Object.assign({},st,{scope:st.scope.map(c=>c.k==='rest'?{k:'where',v:'all',not:false}:c)}); } // "show the rest" with nothing before it: every photo back
  if(!v) return no('');
  if(v.k==='best'&&!v.n&&!(st.arr&&st.arr.each)) v.n=1; // best: the best one (never "best how many?")
  if(v.k==='group'&&!v.by) v.by='similar'; // grouped by what looks alike (never "by what?")
  const A=st.arr||{}; if('orderBy' in A&&!A.orderBy) A.orderBy='sharp'; // ranked by focus (never "rank by what?")
  const xo=[],xu=[],xs=[]; // what the canvas does with the result: order, marks, a way of working, locks
  if(A.groupBy){ xo.push({op:'group',by:A.groupBy}); xu.push({op:'group',restore:true}); xs.push(A.groupBy==='none'?'one row':'by '+(A.groupBy==='body'?'camera':A.groupBy==='src'?'source':A.groupBy==='hi'?'highlights':A.groupBy)); }
  if(A.orderBy){ const ob=A.orderBy; xo.push(Object.assign({op:'order',by:ob==='newest'?'time':ob==='dark'||ob==='bright'?'lum':ob==='soft'?'sharp':ob,dir:ob==='time'||ob==='dark'||ob==='soft'?'asc':'desc'},v&&v.k==='best'&&v.n>4?{land:false}:{})); /* the best N, ranked: a list to read, not a best few to compare (land:false; live91 hard-25) */ xu.push({op:'order',restore:true}); xs.push(ob==='smile'?'most smiling first':ob==='eyes'?'eyes open first':ob==='expo'?'best exposed first':ob==='time'?'in time order':ob==='newest'?'newest first':ob==='dark'?'darkest first':ob==='bright'?'brightest first':ob==='soft'?'softest first':'ranked by '+(RANKSAY[ob]||'focus')+(A.tie?', ties by time':'')); }
  if(A.mark){ xo.push({op:'mark',what:A.mark}); xu.push({op:'mark',what:null}); xs.push('focus marks'); }
  if(A.mode){ xo.push({op:'mode',v:A.mode}); xu.push({op:'mode',v:null}); xs.push('pick one per row'); }
  if(A.lock!=null){ xo.push({op:'lock',v:A.lock}); xu.push({op:'lock',v:!A.lock}); xs.push(A.lock?'decided rows locked':'rows unlocked'); }
  if(A.view){ xo.push({op:'tv',kind:A.view}); xu.push({op:'tv',kind:null}); xs.push(VIEWSAY[A.view]); }
  const CV=A.canvas||[]; if(CV.some(x=>x.k==='goto'&&x.v==null)) return no('go to what time? say one: go to 9:30'); if(CV.length&&st.unknown.length) return no('"'+st.unknown[0]+'" is not a word it knows'); /* unfurl the clouds: never every stack */
  const plus=p=>{ if(p.ok&&CV.length){ const ids=st.scope.length||ctx.view?r.ids:null, cs=CV.map(cvSay); if(st.scope.length&&CV.every(x=>['stack1','move','join','split','select','photo','export'].includes(x.k))&&p.ops.length===1&&p.ops[0].op==='view'){ p.ops=[]; p.undo=[]; p.report=''; } /* the photos named are what the step works on (select the storefronts), not a filter */ CV.forEach(x=>{ xo.push(cvOp(x,!st.scope.length&&(x.k==='export'||x.k==='move'&&x.v&&typeof x.v==='object')?null:ids)); xu.push({op:x.k,restore:true}); }); /* a place by name or a save with no one named: what is in hand (the selection), not everything on screen */ xs.push(...cs); p.canvasSay=cs; } if(!p.ok||!xo.length) return p; p.ops=p.ops.concat(xo); p.undo=xu.concat(p.undo); p.report=(p.report?p.report+' · ':'')+xs.join(' · '); return p; };
  const r=resolve(st,items,ctx); if(r.missing.length) return no((r.missing[0]==='ageTier'?'ages are being read on the Mac (⏎ waits for them)':r.missing[0]==='who'?'nobody is named yet · who’s who':({sig:'focus and exposure',tags:'what is in the photos',text:'text in the photos'}[r.missing[0]]||r.missing[0])+' has not been measured for this shoot yet'));
  if(st.add&&ctx.view&&st.scope.length&&(!st.verb||st.verb.k==='show')){ const had=new Set(ctx.view), more=r.ids.filter(id=>!had.has(id)); r.ids=items.filter(it=>had.has(it.id)||more.includes(it.id)).map(it=>it.id); r.set=items.filter(it=>r.ids.includes(it.id)); xs.push(more.length?'+'+more.length+' added to the '+had.size+' shown':'all already shown'); } // "and the river too": what is on screen and these (motion f10)
  if(r.sig){ if(r.sig.rankBy){ xo.unshift({op:'order',by:r.sig.rankBy,dir:'desc'}); xu.unshift({op:'order',restore:true}); } xs.unshift(r.sig.reply); } // attribute words: ordered by the signal (LuminaAsk.rank('sig:…')), the reply line said
  // the burst pass, only when the words say bursts ("go through the bursts", "eyes open first", "bursts with people", "compare this burst"): Sort's own grid on the
  // bursts, or with "compare" / side by side each burst's best three side by side. A find with "one at a time" or "compare" is a temporary view (the tv op), not this.
  { const BV=(A.bv||[]).slice(); if(!S&&!BV.length&&A.each===true&&A.view==='strip'&&(!v||v.k==='show')){ BV.push('go'); BV.v=true; if(A.orderBy==='sharp'){ delete A.orderBy; const oi=xo.findIndex(x=>x.op==='order'); if(oi>=0){ xo.splice(oi,1); const ui=xu.findIndex(x=>x.op==='order'); if(ui>=0) xu.splice(ui,1); const si=xs.findIndex(x=>/^ranked by/.test(x)); if(si>=0) xs.splice(si,1); } } } // bursts one by one: the burst pass (V), not the one-at-a-time view (soft-walk soft-19, 25, 26)
    if(BV.length){ const o={op:'bursts',kind:BV.includes('cmp')||A.view==='compare'?'compare':A.view==='strip'&&!BV.v?'one':'grid'}; if(BV.includes('eyes')) o.order='eyes'; if(BV.includes('people')) o.only='people';
      const say=((BV.v?'burst pass':'bursts')+(o.kind==='compare'?' side by side':o.kind==='one'?' one at a time':'')+(o.order?' · eyes open first':'')+(o.only?' · with people':'')).slice(0,56), ti=xo.findIndex(x=>x.op==='tv');
      if(ti>=0){ xo.splice(ti,1,o); const ui=xu.findIndex(x=>x.op==='tv'); if(ui>=0) xu.splice(ui,1,{op:'bursts',kind:null}); const si=xs.indexOf(VIEWSAY[A.view]); if(si>=0) xs.splice(si,1,say); else xs.push(say); }
      else { xo.push(o); xu.push({op:'bursts',kind:null}); xs.push(say); } } }
  const who=st.scope.length?st.scope.map(chipText).join(', '):ctx.view?'these':'everything', n=r.ids.length, photos=k=>k+' photo'+(k===1?'':'s');
  if(A.rate!=null||'label' in A){ // stars and labels on a set: what the scope (or the best of each burst, or what shows) names; a star keeps, as the keys do
    if(st.unknown.length) return no('"'+st.unknown[0]+'" is not a word it knows');
    if(A.label===null) return no('which colour? red, yellow, green, blue or purple');
    if(v.k==='drop'||v.k==='look'||v.k==='group') return no('stars and labels go on photos you keep or name: 5 stars to the best of each burst');
    // nobody said which (owner 2026-12-03: never "on which photos?"): the photos on screen, else the whole shoot, as r.set already is
    const ids=r.set.map(it=>it.id); if(!ids.length) return no(v.k==='best'?'no bursts here':'no photos match');
    const ops=[],undo=[], k=(v.k==='keep'||A.rate>0)?r.set.filter(it=>!it.kept).map(it=>it.id):[];
    if(k.length){ ops.push({op:'keep',ids:k}); undo.push({op:'unkeep',ids:k}); }
    if(A.rate!=null){ ops.push({op:'rate',ids,n:A.rate}); undo.push({op:'rate',ids,n:null}); }
    if('label' in A){ ops.push({op:'label',ids,v:A.label}); undo.push({op:'label',ids,v:null}); }
    const what=[v.k==='best'?(v.n?'the best '+v.n:st.arr&&st.arr.each==='row'?'the best of each row':'the sharpest of each burst'):'',A.rate!=null?(A.rate?'★'.repeat(A.rate):'no stars'):'','label' in A?(A.label?A.label.toLowerCase()+' label':'no label'):''].filter(Boolean).join(' · ');
    return plus({ok:true,why:'',ops,undo,n:ids.length,report:(st.scope.length||ctx.view?who+' · ':'')+what+' · '+photos(ids.length)}); }
  if(v.k==='group'&&!(st.scope.length&&!n)){ const ops=[{op:'group',by:v.by}], undo=[{op:'group',restore:true}];
    if(st.scope.length){ ops.unshift({op:'view',ids:r.ids}); undo.push({op:'view',restore:true}); }
    return plus({ok:true,why:'',ops,undo,n,report:(st.scope.length?who+' · ':'')+(v.by==='none'?'one row':'by '+(v.by==='body'?'camera':v.by==='src'?'source':v.by==='hi'?'highlights':v.by))}); }
  if(!n&&st.arr&&st.arr.each==='row') return no('every row is all duds: focus missed, blown and gone, or eyes shut');
  if(!n&&v.k==='best'&&st.arr&&st.arr.each===true){ const sc=items.filter(it=>matches(it,st.scope,ctx)), m=sc.length, inB=sc.filter(it=>it.alike!=null||it.stack!=null).length, E=st.arr.edge; // the scope found photos; only the bursts are missing
    if(m&&!inB) return no(m===1?'that photo is not in a burst':'none of these '+m+' photos is in a burst');
    if(m&&E) return no('the '+edgeSay(E).replace(/^(first|last) 1$/,'$1 photo')+' '+(E.n===1?'is':'are')+' not in a burst · '+inB+' of these '+m+' are'); /* never "none is in a burst" when the edge cut the bursts away */
    if(m&&sc.some(it=>it.rmd)) return no('every burst here was set aside by hand'); }
  if(!n&&st.scope.some(c=>QK.includes(c.k))){ const q=st.scope.filter(c=>QK.includes(c.k)), rest=st.scope.filter(c=>!QK.includes(c.k)), m=items.filter(it=>matches(it,rest,ctx)).length, U=cantSay(unknowns(st,items,ctx));
    if(m) return no('none '+q.map(c=>chipText(Object.assign({},c,{or:false}))).join(', ')+(rest.length?' of the '+m+' '+rest.map(c=>chipText(Object.assign({},c,{or:false}))).join(', '):'')+(U?' · '+U:'')); } // best bund, none in focus: say so, never fall back
  if(!n&&st.arr&&(st.arr.bands||st.arr.edge)&&!(st.verb&&CHANGE(st.verb))&&st.scope.length&&st.scope.every(c=>!c.not&&(c.k==='dec'||c.k==='keep'))){ // "rejects at the bottom" where nothing is rejected: said in the band, the order kept (7304953e as21; never a band of the others called "rejected")
    const pool=ctx.view?items.filter(it=>ctx.view.has(it.id)):items, c0=st.scope[0], nm=st.scope.length===1?(c0.k==='keep'?'nothing kept':({out:'no rejects',maybe:'no maybes',none:'nothing undecided'})[c0.v]||'none '+chipText(c0)):'none '+st.scope.map(chipText).join(', ');
    if(pool.length) return {ok:true,why:'',ops:st.arr.bands?[{op:'bands',bands:[{name:nm,ids:pool.map(it=>it.id)}],say:null,first:false}]:[],undo:[],n:pool.length,report:nm+' · nothing to move'}; }
  if(!n){ const d0=st.scope.find(c=>c.k==='day'&&!c.not&&(ctx.day0==null||c.v<1||c.v>ctx.days)); // a day the shoot doesn't have, beside other words: said, and the rest answered (live-check ask-ship as16)
    if(d0&&(st.scope.length>1||st.sig)){ const w=ctx.day0==null?'no photo has a date':'the shoot has '+ctx.days+' day'+(ctx.days===1?'':'s'), p2=plan(Object.assign({},st,{scope:st.scope.filter(c=>c!==d0)}),items,ctx); if(p2.ok) p2.report=(p2.report?p2.report+' · ':'')+w; /* the reading first: the page titles the band by the report's first part (7304953e as32: a band called "the shoot has 1 day") */ else p2.why=w+' · '+p2.why; return p2; } }
  if(!n){ const d=st.scope.find(c=>c.k==='day'&&!c.not&&!items.some(it=>dayOf(it,ctx)===c.v));
    const pt=st.scope.find(c=>c.k==='part'&&!c.not), off=pt&&clockOff(items);
    if(!d&&off&&pt.v==='night'&&!st.scope.some(c=>c.k==='is'&&c.v==='dark')){ const p2=plan(Object.assign({},st,{scope:st.scope.map(c=>c===pt?{k:'is',v:'dark',not:false}:c)}),items,ctx), w='night = the dark ones (the camera’s clock is off: most dark photos are at '+off+')'; if(p2.ok){ p2.report=w+(p2.report?' · '+p2.report:''); return p2; } } // never "try dark": the dark ones, said (owner 2026-12-03: never push an ask back; live91 hard-12)
    { const tm=st.scope.find(c=>c.k==='time'&&!c.not&&Array.isArray(c.v)), off2=tm&&clockOff(items); if(!d&&off2&&(tm.v[0]>=17*60||tm.v[1]<=6*60)&&!st.scope.some(c=>c.k==='is'&&c.v==='dark')){ const p2=plan(Object.assign({},st,{scope:st.scope.map(c=>c===tm?{k:'is',v:'dark',not:false}:c)}),items,ctx), w=chipText(tm)+' = the dark ones (the camera’s clock is off: most dark photos are at '+off2+')'; if(p2.ok){ p2.report=w+(p2.report?' · '+p2.report:''); return p2; } } } // "those after 6pm" on a shoot whose clock is off: the evening is what looks like it (ask-ship as32)
    if(!d&&off) return no('no '+pt.v+' photos by the camera’s clock; most dark photos are at '+off+', so the clock may be off: try dark');
    if(st.good&&!S&&st.scope.some(c=>c.k==='keep'&&c.v===true&&!c.not)&&!items.some(it=>it.kept)){ const st2=Object.assign({},st,{scope:st.scope.filter(c=>!(c.k==='keep'&&c.v===true)),verb:{k:'show'},arr:Object.assign({},st.arr||{},{orderBy:'sharp'})}); delete st2.good; const p2=plan(st2,items,ctx); if(p2.ok){ p2.report='nothing kept yet · the sharpest first'+(p2.report?' · '+p2.report:''); return p2; } } // "the good ones" before anything is kept: the best reading, said (live-check ask-ship as18, as40)
    if(st.scope.length===1&&st.scope[0].k==='keep'&&st.scope[0].v===true&&!st.scope[0].not) return no('nothing kept yet');
    const grp=[]; for(const c of st.scope){ if(c.or&&grp.length) grp[grp.length-1].push(c); else grp.push([c]); } // people on the bund: what each part finds alone
    if(!d&&grp.length>1){ const each=grp.map(g=>chipText(Object.assign({},g[0],{or:false}))+(g.length>1?' …':'')+' '+items.filter(it=>matches(it,g,ctx)).length); return no(each.join(' and ')+' — no photo is '+(grp.length===2?'both':'all of these')); }
    return no(d?(ctx.day0==null?'no photo has a date':d.v<1||d.v>ctx.days?'the shoot has '+ctx.days+' day'+(ctx.days===1?'':'s'):'day '+d.v+' is '+dateOf(ctx,d.v)+': no photos that day'):st.scope.length&&st.scope.every(c=>c.k==='seen'&&c.v===false&&!c.not)?'nothing missed · every row seen':st.scope.length&&st.scope.every(c=>c.k==='rowkept'&&c.v===false&&!c.not)?'every row has a keeper':st.scope.length===1&&st.scope[0].k==='stars'&&!st.scope[0].not?(st.scope[0].v==='any'?'no photo is rated yet':'no photo has '+st.scope[0].v+' star'+(st.scope[0].v===1?'':'s')+' yet'):'no photos match'); } /* "show me the 5 stars" before any are rated: said as that */
  if(A.bands&&(v.k==='show'||v.k==='group')){ // bands: the photos named, then (separate X from Y) Y's, then the rest; every photo on screen in one, none hidden
    if(!st.scope.length) return no('on top: which photos? people on top, the dark ones first');
    const B=A.bands, pool=ctx.view?items.filter(it=>ctx.view.has(it.id)):items, X=new Set(r.ids), xs1=pool.filter(it=>X.has(it.id)).map(it=>it.id);
    const ys=B.other&&B.other.length?pool.filter(it=>!X.has(it.id)&&matches(it,B.other,ctx)).map(it=>it.id):[], Ys=new Set(ys), rest=pool.filter(it=>!X.has(it.id)&&!Ys.has(it.id)).map(it=>it.id);
    if(!xs1.length) return no('none'); const sc1=st.scope.filter(c=>!(c.k==='where'&&c.v==='all'))||[], nm=(sc1.length?sc1:st.scope).map(chipText).join(', '), yw=B.other&&B.other.length?B.other.map(chipText).join(', '):'';
    let bands=[{name:nm,ids:xs1}]; if(ys.length) bands.push({name:yw,ids:ys}); if(rest.length) bands.push({name:'the rest',ids:rest}); if(!B.first) bands=[...bands.slice(1),bands[0]];
    xo.unshift({op:'bands',bands,say:B.say==null?null:B.say,first:!!B.first}); xu.unshift({op:'bands',restore:true});
    xs.unshift(bands.map(b=>b.name+' · '+b.ids.length).join(' / ')); return plus({ok:true,why:'',ops:[],undo:[],n:xs1.length,report:''}); }
  if(st.count&&v.k==='show'&&st.scope.length&&st.scope.every(c=>['keep','dec','stars','mark','rowkept','seen'].includes(c.k))&&!Object.keys(A).length&&!r.sig){ const say=n+' '+(n===1?'photo':'photos')+' · '+who; return {ok:false,done:true,why:say,ops:[],undo:[],n,report:say}; } // how many did I keep: answered on the line, nothing filtered, no undo step (motion q01)
  if(v.k==='show'&&A.view&&!st.scope.length&&!(st.arr&&(st.arr.edge||st.arr.each==='row'))) return plus({ok:true,why:'',ops:[],undo:[],n,report:''}); // "slideshow of these": the view alone, on what shows
  if(v.k==='show') return plus(st.scope.length||(st.arr&&(st.arr.edge||st.arr.each==='row'))||(r.sig&&r.sig.narrow)?{ok:true,why:'',ops:[{op:'view',ids:r.ids}],undo:[{op:'view',restore:true}],n,report:'show '+[st.scope.length?who:'',r.sig&&r.sig.narrow?r.sig.short:'',st.arr&&st.arr.edge?edgeSay(st.arr.edge):'',st.arr&&st.arr.each==='row'?'first pass':''].filter(Boolean).join(', ')+' · '+photos(n)}:{ok:true,why:'',ops:[],undo:[],n,report:''});
  if(v.k==='best'&&(A.view&&!v.said||v.said==='show')) return plus({ok:true,why:'',ops:[{op:'view',ids:r.ids}],undo:[{op:'view',restore:true}],n,report:'show '+(v.n?'the best '+v.n:'the best')+(r.sig&&r.sig.short?' · '+r.sig.short:'')+' · '+photos(n)}); // "compare the best two side by side": a look, never a keep the ask didn't name (live91 mine-27)
  // a decision names its photos: a filter, all said, what is on screen, the photo under the cursor or the selection ("keep this"). One that names none
  // ("give me a reject bin", "keep", "reject these" with nothing showing) never decides the whole shoot: it shows the pile it is about (live-check 2a3e6d11 live91)
  if((v.k==='keep'||v.k==='drop')&&!st.scope.length&&!ctx.view&&!A.view&&st.allSaid===false&&!r.sig&&!(st.arr&&(st.arr.each||st.arr.edge))){ const want=v.k!=='drop', P=k=>k+' photo'+(k===1?'':'s');
    const hand=st.deixis?(ctx.cursor&&ctx.cursor.id!=null?[String(ctx.cursor.id)]:ctx.selection&&ctx.selection.length?ctx.selection.map(String):null):null, H=hand?items.filter(it=>hand.includes(String(it.id))):[];
    if(H.length){ const nm=H.length===1?String(H[0].file||H[0].id).replace(/\.[a-z0-9]+$/i,''):'the '+H.length+' selected', ch=H.filter(it=>!!it.kept!==want).map(it=>it.id), as=!want&&v.rej&&ctx.aside?H.filter(it=>!it.kept&&!it.rmd&&it.mark!=='out').map(it=>it.id):[];
      if(!ch.length&&!as.length) return {ok:false,done:true,why:nm+(want?' is already kept':' is not kept'),ops:[],undo:[],n:0,report:nm+(want?' is already kept':' is not kept')};
      const ops=[], undo=[]; if(ch.length){ ops.push({op:want?'keep':'unkeep',ids:ch}); undo.push({op:want?'unkeep':'keep',ids:ch}); } if(as.length){ ops.push({op:'aside',ids:as,v:true}); undo.unshift({op:'aside',ids:as,v:false}); }
      return plus({ok:true,why:'',ops,undo,n:ch.length+as.length,report:nm+' · '+(want?'keep':as.length?'set aside':'un-keep')}); }
    const pile=items.filter(it=>want?!!it.kept:it.mark==='out'||!!it.rmd).map(it=>it.id), what=want?'kept':'rejected';
    if(!pile.length) return {ok:false,done:true,why:'nothing '+what+' yet · nothing named, nothing changed',ops:[],undo:[],n:0,report:'nothing '+what+' yet'};
    return {ok:true,why:'',ops:[{op:'view',ids:pile}],undo:[{op:'view',restore:true}],n:pile.length,report:what+' · '+P(pile.length)+' · nothing named, nothing changed'}; }
  if(v.k==='keep'||v.k==='best'||v.k==='drop'){ const want=v.k!=='drop', cand=r.set.filter(it=>!!it.kept!==want);
    // a hand decision wins (live-check ask-ship as44, as45): a keep leaves the photos rejected by hand unless the rejects are named; a reject
    // of all of a set ("mark all dancing photos rejects") leaves the ones kept by hand, even when they are all of it (ask-ship 18d35d2f as44)
    const named=st.scope.some(c=>!c.not&&((c.k==='dec'&&c.v==='out')||(c.k==='keep'&&c.v===true))), hand=it=>!named&&(want?it.mark==='out'||!!it.rmd:!!(st.bulk&&v.rej&&it.kept)), held=cand.filter(hand).length, ids=cand.filter(it=>!hand(it)).map(it=>it.id), left=held?' · '+held+(want?' you rejected':' kept by hand')+' left as '+(held===1?'it is':'they are'):'';
    // a reject the ask names ("mark all dancing photos rejects") sets aside what is not kept too, as R does, where the page can (ctx.aside: its rmd) (live-check 48ed37bf as44)
    const aside=!want&&v.rej&&ctx.aside?r.set.filter(it=>!it.kept&&!it.rmd&&it.mark!=='out').map(it=>it.id):[];
    if(aside.length){ const ops=[], undo=[]; if(ids.length){ ops.push({op:'unkeep',ids}); undo.push({op:'keep',ids}); } ops.push({op:'aside',ids:aside,v:true}); undo.unshift({op:'aside',ids:aside,v:false}); return plus({ok:true,why:'',ops,undo,n:ids.length+aside.length,report:who+' · '+(ids.length?'un-keep '+photos(ids.length)+' · ':'')+'set aside · '+photos(aside.length)+left}); }
    if(!ids.length) return no((want?'already kept':'none of these are kept')+left);
    return plus({ok:true,why:'',ops:[{op:want?'keep':'unkeep',ids}],undo:[{op:want?'unkeep':'keep',ids}],n:ids.length,
      report:who+' · '+(v.k==='best'?(v.n?'keep the best '+v.n:st.arr&&st.arr.each==='row'?'keep the best of each row':'keep the sharpest of each burst'):want?'keep':'un-keep')+' · '+photos(ids.length)+left}); }
  if(v.k==='look'){ const e=lookOf(v.key,v.dir), by=v.dir*(v.amount!=null?v.amount:e.steps[ctx.step==null?1:ctx.step]);
    return plus({ok:true,why:'',ops:[{op:'look',ids:r.ids,key:v.key,by}],undo:[{op:'look',ids:r.ids,key:v.key,by:-by}],n,
      candidates:e.steps.map(s=>v.dir*s),report:who+' · '+e.w[0]+' '+sg(by,e.unit)+' · '+photos(n)}); }
  return no('');
}

// ---- how it read you: one short line -------------------------------------------------------------
function glimpse(st,items,ctx){
  if(S&&S.glimpse) return S.glimpse(st,items,ctx||context(items),{resolve,matches,chipText,dayOf,dateOf});
  ctx=ctx||context(items); const out=[];
  if(st.sig){ const r=resolve(st,items,ctx); if(r.sig) out.push(r.sig.reply); } // attribute words: what was done and assumed
  for(const c of st.scope){
    if(c.k==='day'&&ctx.day0!=null) out.push('day '+c.v+' is '+dateOf(ctx,c.v));
    else if(c.k==='has'&&c.v==='words') out.push('words = text Vision read in the photo');
    else if(c.k==='has') out.push(c.v==='people'?'people = a face or a person seen':'sky seen in the photo');
    else if(c.k==='part'&&c.v==='night'&&ctx.nightDark) out.push('night = dark photos or a night sky: the camera’s clock reads '+clockOff(items)+' on dark photos, so it is off');
    else if(c.k==='part'){ const off=clockOff(items); out.push(c.v+' = '+PART[c.v]+' by the camera’s clock'+(off?' · most dark photos are at '+off+': the clock may be off, try dark':'')); }
    else if(c.k==='is'&&(c.v==='dark'||c.v==='bright')) out.push(c.v+' = how bright the photo is');
    else if(c.k==='tag') out.push(c.v+' seen in the photo');
    else if(c.k==='text') out.push('“'+c.v+'” read in the photo');
    else if(c.k==='time') out.push(timeSay(c.v)+' by the camera’s clock, as the rail shows it');
    else if(c.k==='is'&&(c.v==='tall'||c.v==='wide')) out.push(c.v==='tall'?'vertical = upright frames (for portraits of people, say people)':'horizontal = wide frames');
    else if(c.k==='is'&&c.v!=='retake'&&!items.some(it=>it.subSharp!=null)) out.push(c.v+' = detail '+(c.v==='sharp'?ctx.sharpAt+' or more':'under '+ctx.sharpAt));
    else if(c.k==='is'&&c.v==='retake') out.push('retakes = near-identical frames');
    else if(c.k==='light'){ const w=lightSpan(ctx,c.v), D=ctx.dusk; if(w) out.push(c.v+' hour = '+hm(Math.max(0,w[0]))+'–'+hm(Math.min(1439,w[1]))+(D.by==='light'?', by the light: outdoor photos go dim at '+hm(D.at):', by the date (no GPS, no dusk seen in the photos): dusk ≈ '+hm(D.at))); }
    else if(c.k==='face'||c.k==='gaze'||c.k==='smile') out.push({camera:'looking at the camera = the largest face turned under '+FACE.camera+'°',away:'looking away = the largest face turned over '+FACE.away+'°',smile:'smiling = the Mac\'s smile on the largest face, '+FACE.smile+' or more',nosmile:'not smiling = a face whose smile is under '+FACE.smile,close:'close-up = the largest face is '+Math.round(FACE.close*100)+' % of the frame or more'}[c.v]);
    else if(c.k==='ppl') out.push('people = faces Vision counted');
    else if(c.k==='dec') out.push(c.v==='none'?'undecided = not kept, not marked maybe or out':c.v==='out'?(ctx.anyOut?'rejected = marked out':'rejected = not kept (nothing is marked out in this shoot)'):'maybes = marked maybe');
    else if(['fl','fnum','exp','iso','flash'].includes(c.k)) out.push(chipText(c)+' from the camera’s file (EXIF)'+(c.k==='fnum'&&c.v==='open'?': the lens’s widest, from its name':''));
  }
  if(st.arr&&st.arr.each==='row') out.push('first pass = in each row the sharpest photo without a flaw you can’t fix (focus missed, blown and gone, eyes shut); a row with only those is all duds');
  const v=st.verb; if(v){
    if(v.k==='best'&&!(st.arr&&st.arr.each==='row')) out.push(st.arr&&st.arr.each&&!v.n?'each burst = a stack of near-identical frames; the sharpest is kept, photos on their own are left':'best = most detail, one per stack');
    else if(v.k==='look') out.push(lookOf(v.key,v.dir).w[0]+' moves '+({ev:'exposure',temp:'white balance',con:'contrast'})[v.key]+', solved per photo');
    else if(v.k==='group'&&v.by==='similar') out.push('similar = rows of photos that look alike');
    else if(v.k==='group'&&v.by==='focus') out.push('rows: in focus, focus missed, can’t tell (the subject holds the crisp detail or not)');
    else if(v.k==='group'&&v.by==='hi') out.push('rows: not blown, blown but fixable, blown and gone, can’t tell');
    if(v.k!=='group'&&st.arr&&st.arr.groupBy==='similar') out.push('rows of photos that look alike'+(v.k==='best'?'; best keeps one per stack':''));
    if(v.k==='show'||v.k==='group') out.push('a view, nothing is changed');
  }
  const QG={focus:'in focus = the subject holds the crisp detail (judged on photos with a subject of 3 % or more)',hi:'blown = white in the preview; fixable = the RAW still holds it (all there, or one or two colours to rebuild); gone = all three lost',sky:'sky colour: a first guess, not yet checked against your eye',eyes:'eyes shut = the less open eye under 0.15',cut:'cut off = a person or animal runs into the frame’s side or top (the thing the line names: its own box, by the vision model)',expo:'needs a lift = half a stop or more brighter, right about 3 times in 4 on your own edits; grain = the lift goes past ISO 3200, grain will show (fitted on your 30 labelled frames)'};
  [...new Set(st.scope.filter(c=>QK.includes(c.k)).map(c=>c.k))].forEach(k=>out.push(QG[k]));
  if(st.scope.some(c=>c.k==='is'&&c.v==='soft')&&items.some(it=>it.subSharp!=null)) out.push('soft is a guess: right about half the time on your labels');
  const U=cantSay(unknowns(st,items,ctx)); if(U&&resolve(st,items,ctx).ids.length) out.push(U);
  const A=st.arr||{};
  if(A.orderBy==='sharp') out.push('rank = most detail first'+(A.tie?', a tie goes to the earlier frame':''));
  if(A.mark) out.push('in or out = where each photo is sharp');
  if(A.mode) out.push('pick one: ⏎ keeps the photo and sets the rest of its row aside');
  if(A.lock) out.push('lock: rows with every photo decided stop taking keys');
  return out.join(' · ');
}

// ---- the same statement back as words (hand and phrase write one thing) --------------------------
function phrase(st){
  const word=c=>{ const x=S&&S.word?S.word(c):null; if(x!=null) return x; if(c.k==='day') return 'day '+c.v; if(c.k==='text') return 'says '+c.v; if(c.k==='time') return timeSay(c.v); const e=WORDS.scope.find(e=>e.k===c.k&&e.v===c.v); return e?e.w[0]:String(c.v).toLowerCase(); };
  const out=st.scope.map(c=>(c.or?'or ':'')+(c.not?'not ':'')+word(c)), v=st.verb;
  if(v){ if(v.k==='best') out.push('best'+(v.n?' '+v.n:'')+(st.arr&&st.arr.each===true?' of each burst':''));
    else if(v.k==='group') out.push('by'+(v.by?' '+Object.keys(WORDS.group).find(w=>WORDS.group[w]===v.by):''));
    else if(v.k==='look') out.push(lookOf(v.key,v.dir).w[0]+(v.amount!=null?' '+v.amount:''));
    else if(v.k==='mark'){ const e=WORDS.verb.find(e=>e.k==='mark'&&e.v===v.v); out.push(e?e.w[0]:'mark'); }
    else if(v.k!=='show'||(!st.scope.length&&!st.arr)) out.push(v.k); }
  const A=st.arr||{};
  if(A.groupBy) out.push('by '+Object.keys(WORDS.group).find(w=>WORDS.group[w]===A.groupBy));
  if(A.each==='row') out.push('first pass');
  if(A.edge) out.push(edgeSay(A.edge));
  if('orderBy' in A) out.push(A.orderBy?'rank by '+(RANKSAY[A.orderBy]||A.orderBy):'rank'); if(A.tie) out.push('tiebreak');
  if(A.mark) out.push('in or out'); if(A.mode) out.push('pick one'); if(A.lock!=null) out.push(A.lock?'lock rows':'unlock');
  (A.canvas||[]).forEach(x=>{ const e=PICK.canvas.find(e=>e.k===x.k&&e.v===x.v); out.push(e?e.w[0]:x.k==='zoom'&&x.v&&x.v.per?x.v.per+' per row':x.k==='zoom'?(x.v>0?'bigger':'smaller'):x.k==='breaks'?'every '+(x.v>=3600?x.v/3600+' h':x.v/60+' min'):x.k==='goto'&&x.v!=null?'go to '+hm(x.v):x.k); });
  return out.join(' ');
}

// ---- autocomplete --------------------------------------------------------------------------------
// list: up to 6 words that still make sense; ghost: what tab would add to the line.
function complete(text,ctx){
  ctx=ctx||{}; const {toks,tail}=parse(text,ctx), raw=String(text||''), known=toks.filter(t=>!t.live), last=known[known.length-1];
  const used=new Set(known.map(t=>t.say).filter(Boolean)), acts=known.some(t=>t.t==='verb'&&t.k!=='show'), anyVerb=known.some(t=>t.t==='verb'), anyScope=known.some(t=>t.t==='scope');
  let pool=[];
  if(last&&last.t==='verb'&&last.k==='group'&&last.by==null) pool=Object.keys(WORDS.group).map(w=>({w,say:w,t:'by'}));
  else if(last&&last.t==='arr'&&last.k==='order'&&last.v==null) pool=['focus','time'].map(w=>({w,say:w,t:'by'}));
  else {
    for(let d=1;d<=(ctx.days||0);d++) if(!ctx.dayHas||ctx.dayHas.includes(d)) pool.push({w:'day '+d,say:'day '+d,t:'scope'});
    const first=e=>e.w.find(w=>w.startsWith(tail));
    for(const e of WORDS.scope){ const w=first(e); if(w) pool.push({w,say:e.w[0],t:'scope'}); }
    for(const k of ['bodies','lenses','sources','tags','people']) for(const x of ctx[k]||[]) pool.push({w:String(x).toLowerCase(),say:String(x).toLowerCase(),t:'scope'});
    if(!acts) for(const e of WORDS.verb){ if(e.k==='show'&&anyVerb) continue; const w=first(e); if(w) pool.push({w,say:e.w[0],t:'verb'}); }
    if(anyScope||anyVerb) for(const e of WORDS.arr){ const w=first(e); if(w) pool.push({w,say:e.w[0],t:'arr'}); }
    pool=pool.filter(p=>!used.has(p.say));
    if(!tail&&!known.length) pool=pool.filter(p=>p.t==='scope');          // an empty line starts with who
    if(!tail&&acts) pool=pool.filter(p=>p.t!=='scope');                  // day 2 keep ▯: the phrase says who and what, so no more who is offered until one is typed
    if(anyScope&&!anyVerb) pool.sort((a,b)=>(a.t==='verb'?0:1)-(b.t==='verb'?0:1)); // then what: "day 2 ke" finishes as keep, not kept
  }
  const seen=new Set(), fit=pool.filter(p=>p.w.startsWith(tail)&&p.w!==tail&&!seen.has(p.say)&&seen.add(p.say)).slice(0,6), list=fit.map(p=>p.w);
  const ready=!!tail;   // the ghost finishes the word being typed, never adds one (owner 2026-12-03: no "…focused" after a space)
  return {tail,list,kinds:fit.map(p=>p.t),ghost:ready&&list.length?list[0].slice(tail.length):''};   // kinds: each word's kind (scope, verb, arr, by), in the list's order
}

const VIEWSAY={strip:'one at a time',compare:'side by side',grid:'in a grid',full:'full screen'};
// the canvas steps of a statement as crumbs, in the order they run: rank, marks, a way of working, locks
function arrSteps(st){ const A=st&&st.arr||{}, out=[];
  if(A.groupBy) out.push(A.groupBy==='none'?'one row':'by '+(A.groupBy==='body'?'camera':A.groupBy==='src'?'source':A.groupBy==='hi'?'highlights':A.groupBy));
  if('orderBy' in A) out.push(A.orderBy==='time'?'time order':A.orderBy==='newest'?'newest first':A.orderBy==='dark'?'darkest first':A.orderBy==='bright'?'brightest first':A.orderBy==='soft'?'softest first':A.orderBy==='smile'?'most smiling first':A.orderBy==='eyes'?'eyes open first':A.orderBy==='expo'?'best exposed first':A.orderBy?'rank by '+(RANKSAY[A.orderBy]||'focus'):'rank by ?'); if(A.tie) out.push('ties by time');
  if(A.mark) out.push('in or out'); if(A.mode) out.push('pick one'); if(A.lock!=null) out.push(A.lock?'lock rows':'unlock'); (A.canvas||[]).forEach(x=>out.push(cvSay(x))); if(A.view) out.push(VIEWSAY[A.view]);
  return out; }

// ---- steps in a row: "the goodfellas ones in a row, then sharpest first, then clear the rest" -------------------
// Each clause is a step the line shows as its own chip. A clause that says no one ("sharpest first", "keep these") works on the
// photos the step before found; one that names some narrows them ("…, then day 2"), unless it says everything; "the rest" is what
// the step before left out. Clauses that only arrange read as one statement with the one before (same as saying it in one breath).
// The steps fold into one plan: one view (the last one shown), the last word on each arrangement, the net keep / un-keep: one undo step.
const STARTS=['then','and then','after that','keep','drop','unkeep','un-keep','reject','clear','show','put','only'];
const STEP=/(?:\s*[;]\s*|[.?!]+\s+(?=\S)|\s*,?\s+(?:and\s+then|then|after\s+that),?\s+|\s*,\s+(?=(?:keep|drop|unkeep|un-keep|reject|clear|show|put|only)\b)|\s*,?\s+but\s+(?=(?:keep|drop|unkeep|un-keep|reject|show|leave)\b))/gi;
const STEP_S=S&&S.starts?new RegExp(STEP.source.replace('keep|drop|unkeep|un-keep|reject|clear|show|put|only',S.starts.join('|')),'gi'):null; // a comma before one of the surface's own verbs starts a step too
function clauses(text){ const raw=String(text||''), out=[]; let at=0; if(S&&S.one){ const r=[raw]; try{ Object.defineProperty(r,'soft',{value:[false],enumerable:false}); }catch(_){} return r; } /* a surface whose phrase is one statement (Export): no steps */
  const re=STEP_S||STEP; re.lastIndex=0; let m;
  const soft=[], bt=[]; let sf=false, bf=false; /* but: the clause began after "but" (an exception: it works on the whole shoot); soft: the clause began after a sentence's end (. ? !), not after then / ; / a comma before a verb */
  while((m=re.exec(raw))){ if(!S&&/(^|\s)(first|on top|at the top|up top)[\s,]*$/i.test(raw.slice(at,m.index))&&/^\s*(the rest|everything else|the others|all the rest|rest|everything)(\s+(below|after|underneath|last|at the bottom))?[\s.!?]*$/i.test(raw.slice(m.index+m[0].length))) continue; /* "people first, then the rest": one split (bands), not two steps */
    if(m.index>at||out.length){ out.push(raw.slice(at,m.index)); soft.push(sf); bt.push(bf); } sf=/^[.?!]/.test(m[0]); bf=/\bbut\b/i.test(m[0]); at=m.index+m[0].length; }
  out.push(raw.slice(at)); soft.push(sf); bt.push(bf); const keep=out.map((c,i)=>!!c.trim()||i===out.length-1), r=out.filter((_,i)=>keep[i]);
  try{ Object.defineProperty(r,'soft',{value:soft.filter((_,i)=>keep[i]),enumerable:false}); Object.defineProperty(r,'but',{value:bt.filter((_,i)=>keep[i]),enumerable:false}); }catch(_){} return r; }
const REST_WHY=S&&S.restWhy||'the rest of what? say it after a step: day 2, then keep the rest';
const CHANGE=v=>!!v&&(v.k==='keep'||v.k==='drop'||v.k==='best'||v.k==='look'||v.k==='mark');
// the words a phrase leaves unread that carry meaning of their own: not one that only qualifies the next word it does read
// ("clock" in "clock tower"), but one standing alone; done: the phrase is finished (⏎), so the last word counts too ("from saturday", "arranged by crispness"). These go to the model first (Debug)
function unread(P,done){ const T=(P&&P.toks||[]).filter(t=>t.t!=='space'&&t.t!=='fill'&&t.t!=='plain'); return T.filter((t,i)=>t.t==='unknown'&&(done||!t.live)&&!(T[i+1]&&T[i+1].t==='scope')).map(t=>t.w); }
function clauseSay(st,inherit){ const v=st.verb, w=st.scope.map(chipText); if(inherit&&!w.length&&CHANGE(v)) w.push('these');
  if(v&&v.k!=='show') w.push(v.k==='drop'?(S?'unmark':'un-keep'):v.k==='group'?(v.by==='none'?'one row':phrase({scope:[],verb:v,unknown:[]})):phrase({scope:[],verb:v,unknown:[]}));
  arrSteps(st).forEach(t=>w.push(t)); return w.join(' · ')||'…'; }
// ---- inside the burst pass (V): the pass's own keys by name, when the page says it is open (ctx.burst = {ids: the frames of the burst at the
// cursor}; soft-walk 9cce33bc). next one / on to the next burst = ⏎'s move without the aside (burstGo +1), go back one / the one before = ⇧⏎
// (burstGo −1), keep this one = K (burstPick), keep all three = K on each frame, the sharpest of this burst, compare this burst = C. Anything
// else goes to the grammar; nothing here sets a burst aside.
function burstChain(text,items,ctx){
  const B=ctx&&ctx.burst; if(!B) return null; const ids=(B.ids||[]).map(String), parts=String(text).split(/\s*;\s*|\s*,?\s+then\s+|\s*\.\s+/).map(q=>q.toLowerCase().replace(/[!?.,]+/g,' ').split(/\s+/).map(w=>SHORT[w]||w).filter(w=>w&&!/^(pls|please|plz|now|ok|okay)$/.test(w)).join(' ')).filter(Boolean);
  if(!parts.length) return null; const ops=[], rep=[]; const by=new Map(items.map(it=>[String(it.id),it]));
  for(const q of parts){ let m;
    if(/^(?:(?:on |go |move )?(?:on )?(?:to |onto )?(?:the )?next(?: one| burst| stack)?|next|on to the next(?: one| burst)?)$/.test(q)){ ops.push({op:'burstGo',v:1}); rep.push('the next burst'); continue; }
    if(/^(?:go )?back(?: one)?$|^(?:the )?(?:one|burst) before(?: this| that)?$|^(?:the |go to the )?(?:previous|last|prior)(?: one| burst)$/.test(q)){ ops.push({op:'burstGo',v:-1}); rep.push('the burst before'); continue; }
    if(/^keep (?:this|this one|it|that|that one|this photo|this frame)$/.test(q)){ ops.push({op:'burstPick',v:'keep'}); rep.push('keep this photo'); continue; }
    if((m=/^keep (?:all (?:three|two|four|five|of them|of this burst)|them all|all|the whole burst|this whole burst|every frame|all the frames)$/.exec(q))){ if(!ids.length) return null; ids.forEach(id=>ops.push({op:'burstPick',v:'keep',id})); rep.push('keep all '+ids.length); continue; }
    if(/^keep the (?:sharpest|best)(?: one)?(?: of (?:this|the) burst| here)?$/.test(q)){ const its=ids.map(id=>by.get(id)).filter(Boolean); if(!its.length) return null; const b=its.slice().sort((x,y)=>(y.sharp||0)-(x.sharp||0))[0]; ops.push({op:'burstPick',v:'keep',id:String(b.id)}); rep.push('keep the sharpest of this burst'); continue; }
    if(/^(?:not this one|pass on this(?: one)?|drop (?:this|this one|it)|un-?keep (?:this|this one|it))$/.test(q)){ ops.push({op:'burstPick',v:'out'}); rep.push('not kept'); continue; }
    if(/^(?:why (?:does it say|is it|is this|does this)|is (?:this|this one|this burst|it) (?:blurry|soft|sharp|in focus|out of focus))\b/.test(q)){ const its=ids.map(id=>by.get(id)).filter(Boolean), sh=its.filter(it=>TEST.is(it,'sharp',ctx)), so=its.filter(it=>TEST.is(it,'soft',ctx));
      const ans=!its.length?'this burst is not measured yet':so.length===its.length?'every frame of this burst reads soft ('+its.length+' of '+its.length+') · K keeps one anyway':sh.length?sh.length+' of '+its.length+' frames read sharp':'focus not measured on this burst yet';
      const Ps=[parse(q+' ',ctx)]; return {parts:[q],Ps,steps:[],segs:[],skipped:[],st:Ps[0].st,burst:true,plan:{ok:false,done:true,why:ans,ops:[],undo:[],n:0,report:ans}}; } // a question in V: a reply, nothing moves (soft-38, 39)
    if(/^compare (?:this|this one|this burst|it|them|these)(?: side by side)?$|^(?:this burst |these )?side by side$/.test(q)){ ops.push({op:'bursts',kind:'compare',ids}); rep.push('this burst side by side'); continue; }
    return null; }
  const Ps=parts.map(q=>parse(q+' ',ctx)), one={parts,Ps,steps:parts.map((q,i)=>({q,st:Ps[i].st,say:q})),skipped:[],st:Ps[Ps.length-1].st,burst:true};
  one.plan={ok:true,why:'',ops,undo:ops.map(o=>({op:o.op,restore:true})).reverse(),n:ids.length,report:rep.join(' · ')}; one.segs=[{st:one.st,plan:one.plan}]; return one; }
// ---- stacks by place and size (Pick; live-check grouping 9cce33bc): "the bursts", "open the third stack", "fold it back", "biggest stacks first",
// "the bursts; the 2nd of those", "how many stacks?", "which stack is the biggest?". A phrase whose every clause is one of these is read here;
// anything else goes to the grammar. Questions answer on the line (done: nothing changes); the canvas's own ops open and fold.
const ORDW={first:1,second:2,third:3,fourth:4,fifth:5,sixth:6,seventh:7,eighth:8,ninth:9,tenth:10,last:-1}, CNTW={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10};
const STK_FIX={burts:'bursts',brusts:'bursts',bursrs:'bursts',burst:'bursts',stak:'stack',staks:'stacks',stakcs:'stacks',stcks:'stacks',teh:'the',em:'them',"'em":'them',pls:'',please:'',plz:'',up:'',again:'',all:'all',stack:'stack'};
function stackList(items){ const by=new Map(); items.forEach(it=>{ const k=it.alike!=null?it.alike:it.stack; if(k==null) return; if(!by.has(k)) by.set(k,[]); by.get(k).push(it); });
  return [...by.values()].filter(g=>g.length>1).map(g=>g.slice().sort((a,b)=>(a.date||0)-(b.date||0))).sort((a,b)=>(a[0].date||0)-(b[0].date||0)); }
function stackSay(g){ const st=it=>String(it.file||it.id).replace(/\.[^.]*$/,''); return st(g[0])+'–'+st(g[g.length-1]).replace(/^[A-Za-z_]+/,'')+' ('+g.length+' photos)'; }
function stackOrd(w){ if(ORDW[w]) return ORDW[w]; const m=/^(\d{1,2})(?:st|nd|rd|th)?$/.exec(w||''); return m?+m[1]:CNTW[w]||null; }
// follow-ups and questions on what shows (live-check 380e0c18 / 215ba151): "open the 2nd one", "why are these blurry", "what day was this shot",
// "those", "fix it", "which day has more night shots", "the ones from before". Questions answer on the line and change nothing.
const FOLLOW_RE=[/^(?:no,? )?(?:open|show(?: me)?|go to|view|look at|see)?\s*(?:that|the|this)?\s*(?:\d+(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last) (?:one|photo|pic|picture|shot|frame|image)$/,
  /^why (?:are|is) (?:these|those|they|this|it|this one|that one|them) (?:so )?(?:blurry|blurred|soft|out of focus|fuzzy|dark|so dark|bright|too bright|grainy|noisy)$/,
  /^(?:what|which) (?:day|date)(?: was| is)? (?:this|it|this one|that|that one|these|those) (?:shot|taken|from)?$|^when (?:was|were) (?:this|it|this one|that|these|those)(?: shot| taken)?$/,
  /^(?:why|what(?:'s| is)) (?:is )?(?:wrong with |off with |bad about )?(?:this|this one|that one|it|these|those|them)(?: one)?(?: so)? ?(?:bad|wrong|off|not good|no good)?$/,
  /^which day (?:has|had) (?:the )?(?:more|most) /, /^(?:what time|when) did (?:the )?.+? (?:start|begin|end|finish|stop)$/,
  /^(?:show (?:me )?|bring back |back to |go back to )?(?:the ones|those|the photos|the set|the ones i had|what i had)(?: from)? (?:before|earlier|last time|a moment ago)$/];
const followQ=t=>{ const q=String(t||'').toLowerCase().replace(/[’‘`]/g,"'").replace(/[?!.]+\s*$/,'').replace(/\s+/g,' ').trim(); return !!q&&FOLLOW_RE.some(r=>r.test(q)); };
function followChain(text,items,ctx){
  const q=String(text).toLowerCase().replace(/[’‘`]/g,"'").replace(/[?!.]+\s*$/,'').replace(/\s+/g,' ').trim(); if(!q) return null;
  const one=(plan,st)=>{ const P=parse(text,ctx); return {parts:[text],Ps:[P],steps:[{q:text,st:P.st,say:q,n:plan.n}],segs:[{st:P.st,plan}],skipped:[],st:P.st,plan}; }, say=why=>one({ok:false,done:true,why,ops:[],undo:[],n:0,report:why});
  const shown=ctx.view?items.filter(it=>ctx.view.has(it.id)):null, file=it=>String(it.file||it.id).replace(/\.[a-z0-9]+$/i,''), cur=ctx.cursor&&ctx.cursor.id!=null?items.find(it=>String(it.id)===String(ctx.cursor.id)):null, sel=ctx.selection&&ctx.selection.length===1?items.find(it=>String(it.id)===String(ctx.selection[0])):null, these=cur||sel||(shown&&shown.length===1?shown[0]:null);
  let m;
  // the Nth photo of what shows, large (never the Nth stack, unless the ask before was about stacks)
  if((m=/^(?:no,? )?(?:open|show(?: me)?|go to|view|look at|see)?\s*(?:that|the|this)?\s*(\w+) (?:one|photo|pic|picture|shot|frame|image)$/.exec(q))&&shown&&shown.length&&stackOrd(m[1])&&!/^(open|show|unfold|expand)? ?(?:the )?\w+ (?:stack|burst)$/.test(q)){ if(ctx.lastAsk&&!ctx._stkPrev){ const K=stackChain(ctx.lastAsk,items,Object.assign({},ctx,{_stkPrev:true,view:null})); if(K&&!K.fail&&K.plan&&K.plan.ok&&K.list) return null; }
    const k=stackOrd(m[1]), it=k<0?shown[shown.length-1]:shown[k-1]; if(!it) return say('there '+(shown.length===1?'is 1 photo':'are '+shown.length+' photos')+' showing');
    return one({ok:true,why:'',ops:[{op:'photo',ids:[it.id]}],undo:[{op:'photo',restore:true}],n:1,report:(m[1]==='last'?'the last':'the '+m[1])+' · '+file(it)+' · large view'}); }
  // "those", "them", "these": what shows, said
  if(/^(?:just |only )?(?:those|them|these|that lot|these ones|those ones|the ones showing|what's showing)$/.test(q)){ if(!shown) return null; return one({ok:true,why:'',ops:[{op:'view',ids:shown.map(it=>it.id)}],undo:[{op:'view',restore:true}],n:shown.length,report:'the '+shown.length+' showing'}); }
  // why are these blurry / dark: the measure, said
  if((m=/^why (?:are|is) (?:these|those|they|this|it|this one|that one|them) (?:so )?(blurry|blurred|soft|out of focus|fuzzy|dark|so dark|bright|too bright|grainy|noisy)$/.exec(q))){ const base=these?[these]:shown||items, soft=/blur|soft|focus|fuzzy/.test(m[1]), dark=/dark/.test(m[1]);
    if(soft){ const n=base.filter(it=>TEST.is(it,'soft',ctx)).length, un=base.filter(it=>typeof it.sharp!=='number').length; if(un===base.length) return say('focus is not measured on these yet'); return say((base.length===1?(n?'it is soft':'it is not soft'):n+' of '+base.length+(n===1?' is soft':' are soft'))+' by the focus measure (detail in the sharpest part of the frame)'+(un?' · '+un+' not measured':'')); }
    if(dark){ const n=base.filter(it=>typeof it.lum==='number'&&it.lum<0.2).length; return say((base.length===1?(n?'it is dark':'it is not dark'):n+' of '+base.length+(n===1?' is dark':' are dark'))+' by their brightness'+(ctx.nightDark?' · shot after dusk':'')); }
    return null; }
  // why is this one bad / what's wrong with these: what the measures say, never a change (live91 caption)
  if(/^(?:why|what(?:'s| is)) (?:is )?(?:wrong with |off with |bad about )?(?:this|this one|that one|it|these|those|them)(?: one)?(?: so)? ?(?:bad|wrong|off|not good|no good)?$/.test(q)&&!/^(?:why|what(?:'s| is)) (?:is )?(?:this|it|these|those|them)$/.test(q)){ const base=these?[these]:shown||items, F=[['soft',it=>TEST.is(it,'soft',ctx)],['dark',it=>typeof it.lum==='number'&&it.lum<0.2],['eyes shut',it=>it.shut===true],['blown highlights',it=>typeof it.high==='number'&&it.high>0.02]];
    const hit=F.map(([w,f])=>[w,base.filter(it=>{ try{ return !!f(it); }catch(_){ return false; } }).length]).filter(x=>x[1]>0), un=base.filter(it=>typeof it.sharp!=='number'&&typeof it.lum!=='number').length;
    if(un===base.length) return say('nothing is measured on '+(base.length===1?'this photo':'these')+' yet');
    if(base.length===1) return say(hit.length?'it is '+hit.map(x=>x[0]).join(', ')+' by the measures':'nothing off by the measures (focus, brightness, eyes)');
    return say(hit.length?hit.map(x=>x[1]+' '+x[0]).join(' · ')+' of '+base.length:'nothing off by the measures on these '+base.length); }
  // what day / when was this shot
  if(/^(?:what|which) (?:day|date)(?: was| is)? (?:this|it|this one|that|that one|these|those) (?:shot|taken|from)?$|^when (?:was|were) (?:this|it|this one|that|these|those)(?: shot| taken)?$/.test(q)){ const base=these?[these]:shown||items, ds=[...new Set(base.filter(it=>it.date).map(it=>dayOf(it,ctx)))];
    if(!ds.length) return say('no date in '+(base.length===1?'this photo':'these photos'));
    if(base.length===1){ const it=base[0], d=new Date(it.date); return say('day '+dayOf(it,ctx)+' · '+dateOf(ctx,dayOf(it,ctx))+' · '+hm(d.getHours()*60+d.getMinutes())+' by the camera’s clock'); }
    return say(ds.length===1?'all on day '+ds[0]+' · '+dateOf(ctx,ds[0]):'days '+ds.sort((a,b)=>a-b).join(', ')); }
  // which day has more night shots
  if((m=/^which day (?:has|had) (?:the )?(?:more|most) (.+)$/.exec(q))){ const P=parse(m[1]+' ',ctx); if(P.st.unknown.length||!P.st.scope.length) return null; const r=resolve(Object.assign({},P.st,{verb:{k:'show'}}),items,ctx); if(r.missing&&r.missing.length) return null; const by={}; r.ids.forEach(id=>{ const it=items.find(x=>x.id===id), d=dayOf(it,ctx); by[d]=(by[d]||0)+1; });
    const days=ctx.days||1, w=m[1].replace(/^the /,''); if(days<=1) return say('the shoot has 1 day · '+r.ids.length+' '+w); const ds=Object.keys(by).map(Number).sort((a,b)=>by[b]-by[a]||a-b); if(!ds.length) return say('no '+w+' on any day'); return say('day '+ds[0]+' · '+by[ds[0]]+' '+w+Array.from({length:days},(_,i)=>i+1).filter(d=>d!==ds[0]).map(d=>' · day '+d+': '+(by[d]||0)).join('')); }
  // what time did the dancing start / end
  if((m=/^(?:what time|when) did (?:the )?(.+?) (start|begin|end|finish|stop)$/.exec(q))){ const P=parse(m[1]+' ',ctx); if(P.st.unknown.length||!P.st.scope.length) return null; const r=resolve(Object.assign({},P.st,{verb:{k:'show'}}),items,ctx); if(!r.ids.length) return null; const L=items.filter(it=>r.ids.includes(it.id)&&it.date).sort((a,b)=>a.date-b.date); if(!L.length) return say('no time on those photos'); const it=/start|begin/.test(m[2])?L[0]:L[L.length-1], d=new Date(it.date);
    return say((/start|begin/.test(m[2])?'from ':'until ')+hm(d.getHours()*60+d.getMinutes())+' · '+file(it)+(ctx.days>1?' · day '+dayOf(it,ctx):'')); }
  // the ones from before: the ask before, again
  if(/^(?:show (?:me )?|bring back |back to |go back to )?(?:the ones|those|the photos|the set|the ones i had|what i had)(?: from)? (?:before|earlier|last time|a moment ago)$/.test(q)){ if(ctx._prevRun) return null; if(!ctx.lastAsk) return say('no ask before this one · nothing changed');
    const C=chain(ctx.lastAsk,items,Object.assign({},ctx,{view:null,lastAsk:null,_prevRun:true})), LOOK=['view','order','breaks','groupBy','tv','photo','stacks','bursts','zoom','perRow'];
    if(C.plan&&C.plan.ok){ const ops=C.plan.ops||[]; if(ops.every(o=>LOOK.includes(o.op))) return C; /* the photos the ask before found, shown again: never its decision again (live-check 2a3e6d11 as41: the ask before kept 58) */
      const st0=(C.segs&&C.segs.length?C.segs[C.segs.length-1].st:C.st)||{scope:[]}, v0=st0.verb||{}, R=resolve(Object.assign({},st0,{verb:v0.k==='best'?v0:{k:'show'}}),items,ctx), ids=new Set((R.missing&&R.missing.length?[...new Set(ops.flatMap(o=>(o.ids||[]).map(String)))]:R.ids.map(String))), ord=items.filter(it=>ids.has(String(it.id))).map(it=>it.id); /* what it named, decided or not */
      if(!ord.length) return say('the ask before was “'+ctx.lastAsk+'” · ↑ brings it back');
      return one({ok:true,why:'',ops:[{op:'view',ids:ord}],undo:[{op:'view',restore:true}],n:ord.length,report:'the '+ord.length+' from “'+String(ctx.lastAsk).slice(0,40)+'” · shown, nothing changed'}); }
    return say('the ask before was “'+ctx.lastAsk+'” · ↑ brings it back'); } // an ask the image match answered is the page's to run again
  return null; }
// "…, dim the rest", "show me the rest dimmed so i can sweep": the step before and the dimming said (mine-23)
function dimSplit(text){ const T0=String(text).replace(/\s+so\s+(?:that\s+)?i\s+can\s+(?:sweep|clear|toss|reject|drop|bin|cull|go through)(?:\s+(?:them|those|it|the rest))?(?:\s+(?:later|after|next))?\s*[.!]?\s*$/i,''); return /^(.*?)[\s,;]*(?:(?:and|then)\s+)?(?:(?:(?:dim|grey out|gray out|fade(?: out)?)\s+(?:the rest|the others|everything else|all the rest|the remaining ones?))|(?:(?:show|leave|have|keep)\s+(?:me\s+)?)?(?:the rest|the others|everything else|all the rest|the remaining ones?)\s+(?:dimmed|greyed out|grayed out|faded(?: out)?))\s*[.!]?\s*$/i.exec(T0); }
function stackChain(text,items,ctx){
  const L=stackList(items); if(!L.length) return null;
  const parts=String(text).split(/\s*;\s*|\s*,?\s+then\s+|\s*\.\s+/).map(q=>q.toLowerCase().replace(/[!?.,]+/g,' ').split(/\s+/).map(w=>w in STK_FIX?STK_FIX[w]:w).filter(Boolean).join(' ')).filter(Boolean);
  if(!parts.length) return null;
  const photosIn=gs=>gs.reduce((s,g)=>s+g.length,0), ops=[], undo=[], rep=[]; let list=null, opened=null, answer=null;
  // a follow-up on a stack ask ("the bursts", then "just the first five"): the page names the ask before (ctx.lastAsk); its stacks are the list (live-check grp-25, grp-26)
  if(ctx&&ctx.lastAsk&&!ctx._stkPrev){ const K=stackChain(ctx.lastAsk,items,Object.assign({},ctx,{_stkPrev:true,view:null})); if(K&&!K.fail&&K.plan&&K.plan.ok&&K.list) list=K.list; }
  const big=()=>L.slice().sort((a,b)=>b.length-a.length||(a[0].date||0)-(b[0].date||0));
  const nth=(gs,n)=>n<0?gs[gs.length-1]:gs[n-1];
  const open=g=>{ const i=ops.findIndex(o=>o.op==='stack1'&&o.v==='open'); const o={op:'stack1',v:'open',ids:[g[0].id]}; if(i>=0){ ops[i]=o; const j=rep.findIndex(x=>/ open$/.test(x)); if(j>=0) rep.splice(j,1); } else { ops.push(o); undo.unshift({op:'stack1',restore:true}); } opened=g; rep.push(stackSay(g)+' open'); };
  for(const q of parts){ let m;
    if(/^(?:(?:show|give|get) (?:me )?)?(?:just |only )?(?:the |my |all (?:the |my )?)?(?:bursts|stacks)$/.test(q)){ list=L; if(!ops.some(o=>o.op==='stacks')){ ops.push({op:'stacks',v:'fold'}); undo.unshift({op:'stacks',restore:true}); } rep.push(L.length+' stacks · '+photosIn(L)+' photos'); continue; }
    if(/^how many (?:bursts|stacks)(?: are there| do i have| have i got| in this shoot| here)?$/.test(q)){ answer=L.length+' stacks · '+photosIn(L)+' photos'; continue; }
    if(/^how many (?:photos|pictures|frames|shots) (?:are )?in (?:the )?(?:bursts|stacks)$/.test(q)){ answer=photosIn(L)+' photos in '+L.length+' stacks'; continue; }
    if(/^which (?:stack|burst) is (?:the )?(?:biggest|largest)$/.test(q)){ answer='the biggest: '+stackSay(big()[0]); continue; }
    if((m=/^what(?:'s| is) in (?:the )?(\w+) (?:stack|burst)$/.exec(q))&&stackOrd(m[1])){ const g=nth(L,stackOrd(m[1])); answer=g?stackSay(g):'there are '+L.length+' stacks'; continue; }
    if(/^(?:(?:show|put|sort|order) (?:the )?)?(?:stacks |bursts )?(?:the )?(?:biggest|largest) (?:stacks |bursts |stack |burst |ones )?(?:first|on top|at the top)$/.test(q)||/^(?:stacks|bursts) (?:biggest|largest) (?:first|on top)$/.test(q)){
      list=big(); const ids=list.flatMap(g=>g.map(it=>it.id)).concat(items.filter(it=>!list.some(g=>g.includes(it))).sort((a,b)=>(a.date||0)-(b.date||0)).map(it=>it.id));
      ops.push({op:'order',by:'sig:stack:1::'+SIG.keep(ids),dir:'desc'}); undo.unshift({op:'order',restore:true}); rep.push('biggest stacks first · '+list[0].length+' photos the biggest'); continue; }
    if((m=/^(?:no )?(?:open|unfold|expand|show) (?:up )?(?:the )?(\w+) (?:stack|burst|one)$/.exec(q))&&stackOrd(m[1])){ const g=nth(list||L,stackOrd(m[1])); if(!g) return {fail:'there are '+(list||L).length+' stacks'}; open(g); continue; }
    if((m=/^(?:no )?(?:the )?(\w+)(?: one| stack| burst)?(?: of (?:those|these|them))?(?: instead)?$/.exec(q))&&stackOrd(m[1])&&(list||opened)&&m[1]!=='last'||(m&&m[1]==='last'&&(list||opened))){ const g=nth(list||L,stackOrd(m[1])); if(!g) return {fail:'there are '+(list||L).length+' stacks'}; open(g); continue; }
    if(/^(?:then )?open (?:it|that|that one|the first)$/.test(q)&&list){ open(list[0]); continue; }
    if(/^(?:then )?open (?:up )?(?:the )?(?:biggest|largest) (?:one|stack|burst)$/.test(q)){ open(big()[0]); continue; } // live91 mine-38
    if(/^(?:stack|group|fold|collapse) (?:up )?(?:the |all the |my )?(?:near[- ]?duplicates|near[- ]?dupes|duplicates|dupes|retakes|similar ones|similar shots|look-?alikes|alike ones)(?: together)?$/.test(q)){ list=L; if(!ops.some(o=>o.op==='stacks')){ ops.push({op:'stacks',v:'fold'}); undo.unshift({op:'stacks',restore:true}); } rep.push(L.length+' stacks · '+photosIn(L)+' photos'); continue; }
    if(/^(?:split|break|divide|cut|group|sort|rows?)(?: (?:it|them|everything|the shoot|the photos))?(?: up)? (?:by|into|per|at) (?:the |each |every )?hours?$/.test(q)&&!ops.some(o=>o.op==='group')){ ops.unshift({op:'group',by:'hour'}); undo.push({op:'group',restore:true}); rep.unshift('by hour'); continue; } // rows per clock hour (live91 mine-20: breaks at 1 h gaps left a 07:54–10:18 shoot in one row)
    if((m=/^(?:just |only )?(?:those but only |only )?the (first|last) (\w+)$/.exec(q))&&list&&(CNTW[m[2]]||/^\d+$/.test(m[2]))){ const k=CNTW[m[2]]||+m[2], gs=m[1]==='first'?list.slice(0,k):list.slice(-k), ids=gs.flatMap(g=>g.map(it=>it.id)); ops.unshift({op:'view',ids}); undo.push({op:'view',restore:true}); rep.push(gs.length+' stacks · '+ids.length+' photos'); list=gs; continue; }
    if((m=/^(?:just |only )?the ones with (\w+)(?: photos| frames)?$/.exec(q))&&list&&(CNTW[m[1]]||/^\d+$/.test(m[1]))){ const k=CNTW[m[1]]||+m[1], gs=list.filter(g=>g.length===k), ids=gs.flatMap(g=>g.map(it=>it.id)); if(!gs.length) return {fail:'no stack has '+k+' photos'}; ops.unshift({op:'view',ids}); undo.push({op:'view',restore:true}); rep.push(gs.length+(gs.length===1?' stack of ':' stacks of ')+k); list=gs; continue; }
    if(/^(?:fold|close|collapse) (?:it|this|that)(?: one| stack)?(?: back)?$/.test(q)||/^(?:fold|close|collapse) (?:it|this) back$/.test(q)||/^(?:fold|close|collapse) (?:the|this) stack(?: back)?$/.test(q)){ ops.push({op:'stack1',v:'fold'}); undo.unshift({op:'stack1',restore:true}); rep.push('stack folded'); continue; }
    if(/^(?:fold|close|collapse) (?:them|these|those|the stacks|stacks|the bursts|bursts|everything)?(?: ?all)?$/.test(q)&&q.split(' ').length>1){ ops.push({op:'stacks',v:'fold'}); undo.unshift({op:'stacks',restore:true}); rep.push('stacks folded'); continue; }
    return null; }
  const Ps=parts.map(q=>parse(q+' ',ctx)), one={parts,Ps,steps:parts.map((q,i)=>({q,st:Ps[i].st,say:q})),segs:[],skipped:[],st:Ps[Ps.length-1].st,stacks:true};
  if(answer&&!ops.length) one.plan={ok:false,done:true,why:answer,ops:[],undo:[],n:0,report:answer};
  else if(answer) return null;
  else one.plan={ok:true,why:'',ops,undo,n:ops.some(o=>o.op==='view')?ops.find(o=>o.op==='view').ids.length:photosIn(list||L),report:rep.join(' · ')};
  one.segs=[{st:one.st,plan:one.plan}]; if(list) Object.defineProperty(one,'list',{value:list,enumerable:false}); return one; }
function chain(text,items,ctx){
  if(S&&S.chain) return S.chain(text,items,ctx||context(items),{parse,resolve,matches,chipText,dayOf,dateOf}); // a surface whose steps fold its own way (Edit: looks)
  ctx=ctx||context(items); if(!S){ const V=burstChain(text,items,ctx); if(V) return V; } if(!S){ const F=followChain(text,items,ctx); if(F) return F; }
  // "no, the river", "actually the boats": a correction, the ask said again (motion f03)
  if(!S){ const t2=String(text).replace(/^\s*(?:no|nope|nah|actually|i mean|sorry|wait|oops)\s*[,.!:]\s*(?:i meant |i mean )?|^\s*(?:nope|nah|actually|i mean|sorry) /i,''); if(t2!==String(text)&&t2.trim()) text=t2; }
  // "where the highlights are blown on the tower shots and put those last": the shots named, the blown ones last (live91 mine-37); "where the highlights are blown": the blown ones
  if(!S) text=String(text).replace(/^(.{3,}?)\s*,?\s+(?:and\s+)?(?:also\s+)?(?:put|move|send|push|drop)\s+(?:the\s+|my\s+|all\s+(?:the\s+)?)?(rejects|rejected ones|rejected photos|rejected|the ones i rejected|keepers|kept ones|the kept ones|blurry ones|soft ones|dark ones|duplicates|retakes)\s+(?:at\s+the\s+bottom|to\s+the\s+bottom|at\s+the\s+end|to\s+the\s+end|last|below|underneath)\s*[.!]?\s*$/i,(m,a,b)=>/\bthen\b/i.test(a)?m:a+' then the '+b.replace(/^the /,'')+' last'); // "pudong at night and also put rejects at the bottom": two asks, the second a band at the end (ask-ship as21)
  if(!S) text=String(text).replace(/^(split (?:it |them |everything )?(?:up )?by (?:the )?hours?) and (?:inside|within|in) each hour (.+?) and ((?:then )?open (?:up )?(?:the )?(?:biggest|largest) (?:one|stack|burst))\s*[.!]?\s*$/i,'$1 then $2 then $3').replace(/\s*,?\s*but\s+keep\s+(?:the\s+)?(?:time\s+order|times?|order)\s+(?:inside|within|in)\s+(?:each|every)\s+(?:section|row|hour|day|group)\s*[.!]?\s*$/i,''); // live91 mine-38, mine-36 (the time order inside each section is what rows keep anyway)
  if(!S) text=String(text).replace(/^\s*(?:i (?:want|wanna|would like) to see |show me |let me see )?where (?:the )?highlights (?:are|get|got) (?:blown|clipped)(?: out)? (?:on|in) (.+?),?(?: and)? (?:put|move|send) (?:those|them|these|the blown ones) (?:last|at the end|to the end|at the bottom)\s*[.!]?\s*$/i,'$1 then the blown ones last').replace(/\bwhere (?:the )?highlights (?:are|get|got) (?:blown|clipped)(?: out)?\b/i,'the blown highlights');
  // "a few more per row", "a couple more across": that many steps (motion f04)
  if(!S) text=String(text).replace(/\b(a few|a couple(?: of)?|couple|some|two|three|2|3) (more|fewer|less) (per row|across|in a row|a row|on a row)\b/i,(x,k,w,r)=>{ const n=/three|3|few/.test(k.toLowerCase())?3:2; return Array(n).fill(w+' '+r).join(' '); });
  // "group by similarity, pick sharpest, dim the rest": the rest dimmed is a view (lit and dimmed), never a decision; "pick" there picks to look at (live-check 48ed37bf mine-23)
  if(!S&&!ctx._show){ const m=dimSplit(text); if(m&&m[1].trim()){ let q=m[1].trim(); const grp=/\b(?:group|stack|cluster)\b[^,;]*\bby\s+(?:similar(?:ity)?|likeness|looks?)\b/i.test(q); q=q.replace(/\s+as\s+(?:the|my|a)\s+picks?\b|\s+as\s+picks\b/i,''); if(grp) q=q.replace(/\b(?:pick|choose|find|show|take|use|get)\s+(?:the\s+)?(sharpest|best)(?:\s+ones?)?(?:\s+(?:of|in|from)\s+each(?:\s+(?:group|stack|burst))?)?/i,'the $1 of each burst'); else q=q.replace(/\b(?:pick|choose|take|use|get)\s+(?=(?:the\s+)?(?:sharpest|best)\b)/i,'show ');
      const c=chain(q,items,Object.assign({},ctx,{_show:true})); if(c.plan&&c.plan.ok){ const P=c.plan; if(P.ops.some(o=>o.op==='keep'||o.op==='unkeep'||o.op==='aside')) return c; const vo=P.ops.find(o=>o.op==='view'); if(vo&&grp){ const bu=it=>it.alike??it.stack, u=new Set(vo.ids); vo.ids=items.filter(it=>u.has(it.id)||bu(it)==null).map(it=>it.id); P.n=vo.ids.length; } if(vo) P.report=String(P.report||'').replace(/ · \d+ photos?(?= · |$)/,'')+' · '+vo.ids.length+(vo.ids.length===1?' photo':' photos')+' · the rest dimmed'; } return c; } } if(!S){ const K=stackChain(text,items,ctx); if(K&&K.fail){ const P=parse(text,ctx); return {parts:[text],Ps:[P],steps:[],segs:[],skipped:[],st:P.st,plan:{ok:false,why:K.fail,ops:[],undo:[],n:0,report:''}}; } if(K) return K; }
  let parts=clauses(text), soft=parts.soft||parts.map(()=>false), but=parts.but||parts.map(()=>false); const rd=(q,i,L)=>parse(i<L.length-1||/[.?!]$/.test(q.trim())?q+' ':q,ctx); let Ps=parts.map(rd); const skipped=[]; /* a sentence that ends in . ? ! is finished, not still being typed */
  // a sentence that says nothing the line can do (a question, an aside) is left out and named, when another one does
  { const says=P=>!!P.st.verb||P.st.scope.length>0||Object.keys(P.st.arr||{}).length>0, live=P=>P.toks.some(t=>t.t==='unknown'&&t.live); if(parts.length>1&&Ps.some(says)&&!Ps.some(P=>CHANGE(P.st.verb))){ /* never beside a step that changes the picks: there every word must be read */ const yn=q=>/^\s*(?:is|are|was|were|do|does|did|can|could|will|would|should|has|have|am)\b[^?]*\?\s*$/i.test(q), /* a yes / no question: asked of the photos, not a step */ keep=Ps.map((P,i)=>(says(P)&&!yn(parts[i]))||(i===Ps.length-1&&live(P)&&!yn(parts[i]))); parts.forEach((q,i)=>{ if(!keep[i]&&q.trim()) skipped.push(q.trim()); }); parts=parts.filter((_,i)=>keep[i]); Ps=Ps.filter((_,i)=>keep[i]); soft=soft.filter((_,i)=>keep[i]); } }
  // sentences kept are one statement again, as before the split: only "then", ";" and a comma before a verb make steps
  { const P2=[], B2=[]; parts.forEach((q,i)=>{ if(i>0&&soft[i]&&P2.length) P2[P2.length-1]+=' '+q; else { P2.push(q); B2.push(!!but[i]); } }); if(P2.length<parts.length){ parts=P2; but=B2; Ps=parts.map(rd); } }
  const one={parts,Ps,steps:[],segs:[],skipped};
  if(!S&&parts.length===1&&/^\s*(?:are|is|was|were|do|does|did|has|have|any)\b/i.test(parts[0])){ const st=Ps[0].st, QK2=['is','focus','hi','eyes','expo','cut','smile','gaze'], qs=st.scope.filter(c=>QK2.includes(c.k)&&!c.or), rest=st.scope.filter(c=>!qs.includes(c)); // "are any of the kids photos blurry?": yes or no, how many of how many (ask-ship as37)
    if(qs.length&&(!st.verb||st.verb.k==='show')){ const r=resolve(Object.assign({},st,{verb:null,arr:null,sig:null}),items,ctx); if(!r.missing.length){ const one1=/\b(?:this|it|this one|that one|this photo|that photo)\b/i.test(parts[0])?(ctx.cursor&&ctx.cursor.id!=null?items.find(it=>String(it.id)===String(ctx.cursor.id)):ctx.selection&&ctx.selection.length===1?items.find(it=>String(it.id)===String(ctx.selection[0])):null):null, base=one1?[one1]:ctx.view&&!rest.length?items.filter(it=>ctx.view.has(it.id)):items, whole=base.filter(it=>matches(it,rest,ctx)), hit=whole.filter(it=>matches(it,qs,ctx));
      if(whole.length){ const what=qs.map(chipText).join(', '), say=(hit.length?'yes · ':'no · ')+(whole.length===1?(hit.length?'it is ':'it is not ')+what:(hit.length===whole.length&&whole.length>2?'all ':'')+hit.length+' of '+whole.length+' '+(hit.length===1?'is ':'are ')+what);
        one.st=st; one.plan={ok:false,done:true,why:say,ops:[],undo:[],n:hit.length,report:say,answer:hit.map(it=>it.id)}; one.steps=[{q:parts[0],st,say:clauseSay(st,!!ctx.view),n:hit.length}]; one.segs=[{st,plan:one.plan}]; return one; } } } }
  if(parts.length===1&&!Ps[0].st.scope.some(c=>c.k==='rest')){ let st=Ps[0].st, p=plan(st,items,ctx);
    if(!p.ok&&!S){ const q0=parts[0], P2=parse(/[.?!]$/.test(q0.trim())?q0+' ':q0,Object.assign({},ctx,{_sigAll:true})); if(P2.st.sig){ const p2=plan(P2.st,items,ctx); if(p2.ok&&p2.ops.length&&!P2.st.unknown.length){ Ps[0]=P2; st=P2.st; p=p2; } } } /* only a reading that does something and reads every word: "eyes closed" with no eyes read says why (ask-pushback); "the after dark frames" is the planner's (ask-planner) */ // the grammar found nothing to do, the attribute words can: "cool tones", "close-ups" on a shoot without faces
 one.st=st; one.plan=p; one.steps=[{q:parts[0],st,say:clauseSay(st,!!ctx.view),n:p.ok?p.n:null}]; one.segs=[{st,plan:p}]; return one; }
  { const u=Ps.findIndex(P=>P.st.unknown.length&&(!P.st.verb||CHANGE(P.st.verb))); if(u>=0){ one.st=Ps[u].st; one.plan={ok:false,why:(parts.length>1?'step '+(u+1)+': ':'')+'"'+Ps[u].st.unknown[0]+'" is not a word it knows',ops:[],undo:[],n:0,report:''}; one.steps=parts.map((q,i)=>({q,st:Ps[i].st,say:clauseSay(Ps[i].st,i>0)})); return one; } }
  one.st=Ps[Ps.length-1].st; one.steps=parts.map((q,i)=>({q,st:Ps[i].st,say:clauseSay(Ps[i].st,i>0||!!ctx.view),n:null}));
  // fold clauses into segments: a clause that names no one and changes nothing new rides with the one before
  const segs=[]; Ps.forEach((P,i)=>{ const st=P.st, S=segs[segs.length-1], named=st.scope.length>0, ch=CHANGE(st.verb);
    if(S&&!named&&!but[i]&&!(ch&&S.toks.some(t=>t.t==='verb'&&CHANGE(t)))&&!S.rest){ S.toks=S.toks.concat(P.toks); S.idx.push(i); return; }
    segs.push({toks:P.toks.slice(),idx:[i],rest:st.scope.some(c=>c.k==='rest'),but:!!but[i]}); });
  let work=items.map(it=>Object.assign({},it)), cur=ctx.view||null; const hist=[], kept0=new Map(items.map(it=>[it.id,!!it.kept])), mark0=new Map(items.map(it=>[it.id,it.mark||null])), arr={}, rng=[], AO=['group','order','mark','mode','lock','tv','bursts','bands'];
  let view=null, viewOp='view', viewNm='', n=0; const asides=[], carried=[], cvs=[], cvSaid=[], reports=[], fail=(k,why)=>{ one.plan={ok:false,why:(segs.length>1?'step '+(segs[k].idx[0]+1)+': ':'')+why,ops:[],undo:[],n:0,report:''}; return one; };
  let tvBefore=false, thenQ=null; const pick0=!S; // the step before opened a view (one at a time, a grid): "then the empty streets as a grid" is a new set, "then just the …" narrows (live-check page-ask mine-35)
  for(let k=0;k<segs.length;k++){ const S=segs[k], st=statement(S.toks), fresh=pick0&&tvBefore&&st.scope.length>0&&!CHANGE(st.verb)&&!st.scope.some(c=>c.k==='rest')&&!S.idx.some(i=>/\b(just|only|those|these|them|of them|among|which|that|ones that|of those)\b/i.test(parts[i])), all=!!S.but||st.scope.some(c=>c.k==='where'&&c.v==='all'&&!c.not);
    // "not the blurry ones but keep the tower": after a step that decides nothing, "but keep …" keeps those in what shows (more of the view), never a keep (live91 hard-8)
    const addTo=!S.but?false:k>0&&st.verb&&st.verb.k==='keep'&&!segs.slice(0,k).some(g=>g.toks.some(t=>t.t==='verb'&&CHANGE(t))); if(addTo) st.verb={k:'show'}; const v0=addTo?(view||(cur?[...cur]:null)):null;
    if(fresh){ thenQ=segs.slice(k).flatMap(g=>g.idx).map(i=>parts[i]).join(' then '); break; } // the next view, after this one (plan.then: the page opens it when this one closes)
    let base=work, c2=Object.assign({},ctx,{view:null,rest:null});
    if(S.rest){ let h=null; for(let j=hist.length-1;j>=0&&!h;j--){ const H=hist[j]; for(const [from,out] of [[H.found,H.set],[H.base||new Set(work.map(it=>it.id)),H.found]]){ const r=[...from].filter(id=>!out.has(id)); if(r.length){ h=new Set(r); break; } } } // the rest of what the step found (best 2 of these: the others), else of what it looked at
      if(!h&&cur) h=new Set(work.filter(it=>!cur.has(it.id)).map(it=>it.id)); if(!h&&ctx.view&&ctx.view.size) h=new Set(work.filter(it=>!ctx.view.has(it.id)).map(it=>it.id)); if(!h&&!pick0) return fail(k,REST_WHY); if(!h){ if(CHANGE(st.verb)){ const ids=work.map(it=>it.id); one.st=st; one.plan={ok:true,why:'',ops:[{op:'view',ids}],undo:[{op:'view',restore:true}],n:ids.length,report:'the rest = every photo (nothing shown before) · '+ids.length+' photos · nothing changed'}; one.segs=[{st,plan:one.plan}]; S.idx.forEach(i=>one.steps[i]={q:parts[i],st:Ps[i].st,say:clauseSay(Ps[i].st,i>0)}); return one; } h=new Set(work.map(it=>it.id)); } /* never ask back (owner 2026-12-03): with nothing before, the rest is every photo, shown, never decided */ c2.rest=h; }
    else if(cur&&!all){ if(st.scope.length) base=work.filter(it=>cur.has(it.id)); else c2.view=cur; }
    if(st.unknown.length&&(!st.verb||CHANGE(st.verb))) return fail(k,'"'+st.unknown[0]+'" is not a word it knows');
    let p=plan(st,base,c2);
    if(!p.ok&&(/^(already kept|none of these are kept)( · |$)/.test(p.why)||p.done||(S.rest&&!c2.rest.size&&CHANGE(st.verb)))) p={ok:true,why:'',ops:[],undo:[],n:0,report:S.rest&&!c2.rest.size?'':p.why}; // nothing to change there: the step is done
    if(!p.ok&&k>0&&view&&st.arr&&!CHANGE(st.verb)&&/^none /.test(p.why||'')) { const nm=String(p.why).split(' · ')[0].replace(/ of the \d+ photos?$/,''); p={ok:true,why:'',ops:st.arr.bands||st.arr.edge?[{op:'bands',bands:[{name:nm,ids:view.slice()}],say:null,first:false}]:[],undo:[],n:view.length,report:nm+' · nothing to move'}; } // "… and put the blown ones last" where none is blown: the step before shows in its order, one band that says so (live91 mine-37, 3fd998a1)
    if(!p.ok) return fail(k,p.why||'nothing to do');
    const pool=c2.view?base.filter(it=>c2.view.has(it.id)):base, set=new Set(st.scope.length||(st.arr&&(st.arr.edge||st.arr.each))||(st.verb&&st.verb.k==='best')?resolve(st,pool,c2).ids:pool.map(it=>it.id));
    if(k>0&&view&&viewNm) for(const o of p.ops) if(o.op==='bands'&&o.bands.length===1&&/^(no|none|nothing) /.test(o.bands[0].name)){ o.bands[0].name=viewNm+' · '+o.bands[0].name; p.report=viewNm+' · '+p.report; } // the band holds the set the step before found: titled by it (7304953e as21)
    for(const o of p.ops){ if(o.op==='view'||o.op==='select'||o.op==='narrow'){ view=o.ids.slice(); viewOp=o.op; viewNm=st.scope.filter(c=>!c.not&&c.k!=='where').map(chipText).filter(w=>!/^(the )?(photos?|shots?|pictures?|everything|all)$/.test(w)).join(', ')||viewNm; } else if(o.op==='aside') asides.push(o); else if(o.op==='lookBy'||o.op==='look') carried.push(o); /* a look step (Pick's goes to Edit, Skim's lookBy) rides through */ else if(o.op==='markAs') o.ids.forEach(id=>{ const it=work.find(x=>x.id===id); if(it) it.mark=o.v; }); else if(o.op==='keep'||o.op==='unkeep'){ const want=o.op==='keep'; o.ids.forEach(id=>{ const it=work.find(x=>x.id===id); if(it) it.kept=want; }); } else if(o.op==='range') rng.push(o); else if(CVO.includes(o.op)) cvs.push(o); else if(AO.includes(o.op)) arr[o.op]=o; } if(p.canvasSay) cvSaid.push(...p.canvasSay);
    const found=st.scope.length?new Set(pool.filter(it=>matches(it,st.scope,c2)).map(it=>it.id)):new Set(pool.map(it=>it.id));
    if(addTo&&v0&&view){ const u=new Set(v0.concat(view)); view=work.filter(it=>u.has(it.id)).map(it=>it.id); set.clear(); view.forEach(id=>set.add(id)); p=Object.assign({},p,{n:view.length,report:String(p.report||'').replace(/^show /,'and ').replace(/ · \d+ photos?$/,'')+' · '+view.length+(view.length===1?' photo':' photos')}); }
    tvBefore=p.ops.some(o=>o.op==='tv'&&o.kind);     hist.push({base:cur&&!all?new Set(cur):null,found,set}); cur=set; n=p.n; if(p.report) reports.push(p.report);
    S.idx.forEach(i=>one.steps[i]={q:parts[i],st:Ps[i].st,say:clauseSay(Ps[i].st,i>0||!!ctx.view)}); one.steps[S.idx[S.idx.length-1]].n=p.n; one.segs.push({st,plan:p}); }
  // one plan from the steps
  const on=work.filter(it=>it.kept&&!kept0.get(it.id)).map(it=>it.id), off=work.filter(it=>!it.kept&&kept0.get(it.id)).map(it=>it.id), ops=[], undo=[];
  if(view){ ops.push({op:viewOp,ids:view}); undo.push({op:viewOp,restore:true}); }
  AO.forEach(k=>{ const o=arr[k]; if(!o) return; ops.push(o); undo.unshift(k==='mark'?{op:'mark',what:null}:k==='mode'?{op:'mode',v:null}:k==='tv'?{op:'tv',kind:null}:k==='lock'?{op:'lock',v:!o.v}:{op:k,restore:true}); });
  if(on.length){ ops.push({op:'keep',ids:on}); undo.push({op:'unkeep',ids:on}); } if(off.length){ ops.push({op:'unkeep',ids:off}); undo.push({op:'keep',ids:off}); }
  const mk=work.filter(it=>(it.mark||null)!==mark0.get(it.id)); // a surface with marks of several kinds (Skim): the net mark per clip, and what each had
  if(mk.length){ const to=new Map(), was=new Map(), put=(M,k,id)=>{ if(!M.has(k)) M.set(k,[]); M.get(k).push(id); }; mk.forEach(it=>{ put(to,it.mark||null,it.id); put(was,mark0.get(it.id),it.id); }); to.forEach((ids,v)=>ops.push({op:'markAs',ids,v})); was.forEach((ids,v)=>undo.push({op:'markAs',ids,v})); }
  asides.forEach(o=>{ ops.push(o); undo.unshift({op:'aside',ids:o.ids,v:!o.v}); }); /* set aside (as44) */
  carried.forEach(o=>{ ops.push(o); undo.unshift({op:o.op,ids:o.ids,key:o.key,by:-o.by}); }); /* a surface's look steps (Skim) ride through as they are */
  rng.forEach(o=>{ ops.push(o); undo.push({op:'range',restore:true,ids:o.parts.map(p=>p.id)}); }); // parts of clips (Skim): each step's ranges, in order
  cvs.forEach(o=>{ ops.push(o); undo.unshift({op:o.op,restore:true}); }); // the canvas's moves (Pick), after what the steps show and keep, in the order said
  const ch=on.length+off.length+mk.length+rng.reduce((s,o)=>s+o.parts.reduce((a,p)=>a+p.spans.length,0),0); one.st=one.segs[one.segs.length-1].st;
  one.plan={ok:true,why:'',ops,undo,n:ch||(view?view.length:n),report:reports.join(' → ')+(on.length&&off.length?' · keep '+on.length+', un-keep '+off.length:'')}; if(cvSaid.length) one.plan.canvasSay=cvSaid;
  if(!ops.length) one.plan={ok:false,why:'nothing changes: '+(reports.join(' → ')||'no step does anything'),ops:[],undo:[],n:0,report:''};
  if(thenQ&&one.plan.ok){ const T=chain(thenQ,items,Object.assign({},ctx,{view:null})); if(T.plan&&T.plan.ok){ one.plan.then=[T.plan]; one.plan.report+=' · then '+T.plan.report; } } // "people one at a time, then the empty streets as a grid": two views, one after the other (live-check mine-35)
  return one; }

// ---- what to do next: a few steps that follow from what was just applied (the page shows them as chips) --------------------------
// can: what the canvas has (luminaCanvas methods). Only steps that would work and aren't already in place.
// p (optional): the plan applied; its ops say what is in place, which for steps in a row is more than the last statement says.
function next(st,items,ctx,can,p){ ctx=ctx||context(items); can=can||{}; if(S&&S.next) return S.next(st,items,ctx,can,p); let A=(st&&st.arr)||{}, v=st&&st.verb, k=v&&v.k, by=k==='group'?v.by:A.groupBy; const out=[];
  if(p&&p.ok&&p.ops&&p.ops.length){ const O=x=>p.ops.find(o=>o.op===x), g=O('group'), o=O('order'), view=O('view')||g||o||O('mark')||O('mode');
    A={orderBy:o?(o.by==='time'&&o.dir==='desc'?'newest':o.by):undefined,mark:O('mark')?O('mark').what:undefined,mode:O('mode')?O('mode').v:undefined}; by=g?g.by:undefined;
    k=O('keep')&&!view?'keep':O('unkeep')&&!view?'drop':'show'; }
  const arr=!!can.arrange, sharp=items.some(it=>it.sharp!=null);
  if(k==='keep'||k==='best'){ out.push('show kept'); if(arr&&sharp) out.push('kept sharpest first'); return out.slice(0,3); }
  if(k==='drop') return ['show kept'];
  if(arr&&sharp&&A.orderBy!=='sharp') out.push('sharpest first');
  if(arr&&by!=='similar'&&can.similar) out.push('no two alike');
  if(arr&&by==='similar'&&!A.mode&&can.mode) out.push('pick one');
  if(arr&&A.orderBy==='sharp'&&!A.mark) out.push('in or out');
  out.push('keep these');
  if(arr&&!by&&(ctx.bodies||[]).length>1) out.push('by camera');
  return out.slice(0,3); }

// ---- a word it doesn't know: the nearest word it does (a Vision label the shoot has first), never acted on ----------------------
const NOFIX=/^(rain|rains|rainy|raining|rained|wet|snow|snowy|snowing|fog|foggy|mist|misty|sunny|cloudy|overcast|windy|stormy|storm|drizzle|hazy)$/; // weather: real words with no measure; never "fixed" into one (rainy is not grainy: ask-ship as23)
const lev=(a,b)=>{ let p=[...Array(b.length+1).keys()]; for(let i=1;i<=a.length;i++){ const c=[i]; for(let j=1;j<=b.length;j++) c[j]=Math.min(p[j]+1,c[j-1]+1,p[j-1]+(a[i-1]===b[j-1]?0:1)); p=c; } return p[b.length]; };
function suggest(text,ctx){ ctx=ctx||{}; const P=parse(String(text||'').replace(/\s*$/,' '),ctx), U=P.toks.filter(t=>t.t==='unknown'); if(!U.length||U.some(u=>NOFIX.test(u.w))) return null; /* a weather word is neither fixed nor dropped: the image match looks for it */
  const tags=(ctx.tags||[]).map(String), words=[...new Set(tags.concat(Object.keys(WORDS.scene).filter(k=>WORDS.scene[k].some(t=>tags.includes(t))),[...TABLE.keys()].filter(w=>!WORDS.stop.includes(w)&&w.length>2&&!TABLE.get(w).cv),(ctx.bodies||[]).concat(ctx.lenses||[]).map(x=>String(x).toLowerCase())))];
  const near=w=>{ const fx=ctx.fixes&&ctx.fixes[w]; if(typeof fx==='string'&&fx) return fx; /* the Mac's fix (lumina.askWords: lemma or spelling), when the page has asked for it */ const lim=w.length<=4?1:w.length<=7?2:3; let best=null,d0=99; for(const x of words){ if(Math.abs(x.length-w.length)>lim) continue; const d=lev(w,x)-(tags.includes(x)?0.5:0); if(d<d0){ d0=d; best=x; } } return d0<=lim?best:null; };
  const known=P.toks.some(t=>t.t!=='unknown'), fix={}; let q=String(text||'');
  for(const u of U){ const n=near(u.w); fix[u.w]=n; q=q.replace(new RegExp('(^|\\s)'+u.w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?=\\s|$|[,;.!?])','i'),n?'$1'+n:'$1'); }
  q=q.replace(/\s{2,}/g,' ').trim(); const ok=q&&q!==String(text||'').trim()&&(known||Object.values(fix).some(Boolean));
  return ok?{q,word:U[0].w,to:fix[U[0].w]||null}:null; }

// a surface that reads loosely (Skim): any phrase → marks, a view of the grid, a find, or a few words on why nothing changes; never a question back
let VOC=null; const loose=S&&S.loose?(text,items,ctx,env)=>{ const C=ctx||context(items), E=env||{}, R=S.loose(text,items,C,E,{parse,chain,resolve,matches,chipText,dayOf,dateOf,vocab:()=>VOC||(VOC=[...TABLE.keys()].filter(w=>!WORDS.stop.includes(w)))}); if(R&&S.why) try{ const w=S.why(text,items,C,R); if(w) R.why=w; }catch(_){}
  if(R&&R.kind!=='find'&&E.spelt&&E.spelt.length){ const sp=E.spelt.map(([a,b])=>'“'+a+'” read as '+b).join(', '); R.why=R.why?sp+' · '+R.why:sp; } return R; }:null;
return Object.assign({rank,RANKSAY,FACE,COL,duskOf,lightSpan,CVO,cvSay,judge,judgeWords,pickScore,propose,JUDGE,unknowns,WORDS,context,parse,paint,placeKeep,statement,matches,resolve,plan,glimpse,phrase,complete,chipText,arrSteps,clockOff,clauses,chain,unread,next,suggest},loose?{loose,lenFit:S.lenFit,steps:S.steps,brief:S.brief}:{});
}
// LuminaAsk is Pick's line, as before; LuminaAsk.surface('skim') is the same engine over clips, 'edit' over the look, 'export' over the Save and Export steps (each built once, when first asked for)
const SURFACES={skim:SKIM,edit:EDIT,export:EXPORT}, BUILT={}, LuminaAsk=build(null);
LuminaAsk.SIG=SIG; // the attribute reasoner (Tools/askplan re-exports it)
LuminaAsk.span=SPAN;
// People by age, relative to the shoot ("aunts and uncles", "grandparents", "the kids", "younger folks"). faces: every face the Mac aged
// ([{id, age, sure}], id = its photo; lumina.ages). The vision model's ages run high and narrow on young adults (on mehendi the bride is
// 34 to it), so no absolute band is trusted: the faces split in two by age (2-means), the lower cluster is the shoot's young cohort (the
// couple and their friends, the most photographed), and each word is read against it (Tools/peopleage/REPORT.md, 188 faces labelled):
//   older relatives: sure past the split (and 6 spreads past the young median), maybe past 3 spreads; spread = the young cohort's median
//     absolute deviation, at least 1.5 years. Mehendi: split 45, young 34 ± 1.5 → 14 sure (14 right), 11 maybe (4 right), 0 young called sure.
//   grandparents: 6 spreads past the young median and min(68, older median + 15) sure, min(60, older median + 8) maybe; the older median is
//     every face past 3 spreads (mehendi: 48 → 75 / 85 sure, the three at 58 maybe).
//   the kids: at most min(12, young median − 12) sure, min(17, young median − 6) maybe.
//   younger folks: past the kids' maybe and within 2 spreads over the young median sure, 3 maybe.
// A face the model said it was unsure of (sure < 0.5) is never more than maybe. A photo takes its best face's tier: 1 sure, 2 maybe.
// Returns null under 4 aged faces. Nothing here names anyone: a face is an age.
LuminaAsk.cohort=function(faces,opt){
  const F=(Array.isArray(faces)?faces:[]).filter(f=>f&&f.id!=null&&typeof f.age==='number'&&isFinite(f.age)), A=F.map(f=>f.age).sort((a,b)=>a-b);
  if(A.length<4) return null;
  const mean=x=>x.reduce((a,b)=>a+b,0)/x.length, med=x=>{ const y=x.slice().sort((a,b)=>a-b), n=y.length; return n%2?y[n>>1]:(y[n/2-1]+y[n/2])/2; };
  let lo=A[0], hi=A[A.length-1]; for(let i=0;i<60;i++){ const t=(lo+hi)/2, a=A.filter(x=>x<=t), b=A.filter(x=>x>t); if(!a.length||!b.length) break; const l2=mean(a), h2=mean(b); if(l2===lo&&h2===hi) break; lo=l2; hi=h2; }
  const AN=(opt&&Array.isArray(opt.anchor)?opt.anchor:[]).filter(x=>typeof x==='number'&&isFinite(x)), split=(lo+hi)/2, low=A.filter(x=>x<=split), high=A.filter(x=>x>split), ym=AN.length?med(AN):med(low), sp=Math.max(1.5,AN.length>=3?med(AN.map(x=>Math.abs(x-ym))):med(low.map(x=>Math.abs(x-ym)))), /* opt.anchor: the couple's own faces as the model aged them are the young cohort (who's who), not a guess from the split */ O=A.filter(x=>x>ym+3*sp), om=O.length?med(O):null; /* the older faces: every face clearly past the young cohort (a lone grandparent can be a 2-means cluster of its own) */
  const two=high.length>=2&&hi-lo>=8; /* an older cohort of its own; else only a face far past the young one is sure */
  const T={ older:x=>x>Math.max(two?split:-1,ym+6*sp)?1:x>ym+3*sp?2:0,
    senior:x=>om==null||x<=ym+6*sp?0:x>=Math.min(68,om+15)?1:x>=Math.min(60,om+8)?2:0,
    child:x=>x<=Math.min(12,ym-12)?1:x<=Math.min(17,ym-6)?2:0,
    young:x=>x<=Math.min(17,ym-6)?0:x<=ym+2*sp?1:x<=ym+3*sp?2:0 };
  const tiers={older:{},senior:{},child:{},young:{}};
  for(const f of F) for(const k in T){ let t=T[k](f.age); if(t===1&&typeof f.sure==='number'&&f.sure<0.5) t=2; if(t&&(!tiers[k][f.id]||t<tiers[k][f.id])) tiers[k][f.id]=t; }
  const r=x=>Math.round(x);
  return {faces:A.length,split:r(split*10)/10,young:{median:ym,spread:sp},anchored:AN.length,older:om==null?null:{median:om},twoCohorts:two,tiers,
    say:'young ≈ '+r(ym)+(AN.length?' (the couple, '+AN.length+' faces)':'')+(om!=null?' · older ≈ '+r(om):'')+' · '+A.length+' faces'};
};
// The tiers of one age word over the photos given, in their order: [{ids sure}, {ids maybe}, {ids rest}]; nothing is left out.
LuminaAsk.cohortTiers=function(co,word,ids){ const T=co&&co.tiers&&co.tiers[word]||{}, out=[[],[],[]]; for(const id of ids||[]) out[T[id]===1?0:T[id]===2?1:2].push(id); return {sure:out[0],maybe:out[1],rest:out[2]}; };
LuminaAsk.COHORT_SAY={older:'older relatives',senior:'grandparents',child:'the kids',young:'younger folks'};
// Who is who per photo (Debug builds, lumina.people): people [{id, name, role: bride|groom|other, side}], match {path: [{who, tier}|null per face]}
// (the Mac's PeopleMatch: tier 1 sure, 2 maybe), co the shoot's cohort (or null). Answers {path: {bride, groom, couple, 'bride-family',
// 'groom-family', <name>: 1|2}}. The couple: both in the photo, sure when both are sure. A side's family: someone named on that side
// (sure or maybe as matched), else maybe when that side's bride or groom is in the photo with an older face (co.tiers.older): the
// shoot does not say who is family, so that stays maybe. Nothing here hides a photo; a photo with none of these is the rest.
LuminaAsk.whoTiers=function(people,match,co){ const P=Array.isArray(people)?people:[], byId={}, out={}; for(const p of P) if(p&&p.id) byId[p.id]=p;
  const put=(o,k,t)=>{ if(k&&t&&(!o[k]||t<o[k])) o[k]=t; };
  for(const rel in (match||{})){ const F=match[rel]; if(!Array.isArray(F)) continue; const o={};
    for(const f of F){ const p=f&&byId[f.who], t=f&&(f.tier===1||f.tier===2)?f.tier:0; if(!p||!t) continue; put(o,p.name,t); if(p.role==='bride'||p.role==='groom') put(o,p.role,t); else if(p.side==='bride'||p.side==='groom') put(o,p.side+'-family',t); }
    if(o.bride&&o.groom) o.couple=Math.max(o.bride,o.groom);
    const old=co&&co.tiers&&co.tiers.older&&co.tiers.older[rel]; if(old) for(const s of ['bride','groom']) if(o[s]&&!o[s+'-family']) o[s+'-family']=2;
    if(Object.keys(o).length) out[rel]=o; }
  return out; };
// The ages of the couple's own faces, as the model gave them: the cohort's young anchor. ages {path: [{age}|… per face]}, aligned with match.
LuminaAsk.coupleAges=function(people,match,ages){ const R={}; for(const p of (Array.isArray(people)?people:[])) if(p&&(p.role==='bride'||p.role==='groom')) R[p.id]=1; const out=[];
  for(const rel in (match||{})){ const F=match[rel], A=(ages||{})[rel]; if(!Array.isArray(F)||!Array.isArray(A)) continue; F.forEach((f,i)=>{ const a=A[i]; if(f&&R[f.who]&&f.tier===1&&a&&typeof a.age==='number'&&isFinite(a.age)) out.push(a.age); }); }
  return out; };
LuminaAsk.WHO_SAY={bride:'the bride',groom:'the groom',couple:'the couple','bride-family':"the bride's family",'groom-family':"the groom's family"};
LuminaAsk.surface=name=>SURFACES[name]?(BUILT[name]||(BUILT[name]=build(SURFACES[name]))):null;
// ---- One sentence for a whole shoot (owner 2026-12-14): "pick 10 that capture the end to end and put them up top, that includes people and a wide
// opener, the others into buckets by focus, then auto from a warm 6600, adjusted a little to what is in the photo". Read loosely, clause by clause and in
// any order, into one spec; short follow-ups ("12", "more people", "no signs", "cooler", "swap the third") edit that spec. Pure: no page, no photos moved.
//   read(text, prev) → {n, cover, must:[{w,n}], not:[w], bucket, keep, auto, K, ev, who, ban, hold, unread} | null (not such an ask: the line reads it as before)
//   want(spec, items, ctx) → the words neither the grammar nor the photos' own facts answer (the page asks the image match, ctx.found[w] = [ids])
//   plan(spec, items, ctx) → {top:[id], why:{id:word}, bands:[{name, ids, one, quiet, loud}], miss:[w], say}
//   look(spec, facts, auto) → the sliders one photo ends with
LuminaAsk.set=(()=>{
  const NUM={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,fifteen:15,twenty:20,thirty:30,'a dozen':12,dozen:12,a:1,an:1,some:2,'a few':3,'a couple of':2}, ORD={first:0,second:1,third:2,fourth:3,fifth:4,sixth:5,seventh:6,eighth:7,ninth:8,tenth:9,last:-1};
  const N='(\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|a dozen|dozen)', num=w=>/^\d+$/.test(w)?+w:NUM[w]||0, clampK=k=>Math.max(2500,Math.min(10000,Math.round(k/50)*50));
  const COVER=/\b(end to end|end-to-end|start to finish|beginning to end|(?:whole|entire|full) (?:day|story|shoot|trip|thing|evening|night|wedding|event|session)|(?:tells?|telling) (?:me )?(?:the|a|my|our) (?:\w+ )?(?:story|day|trip)|story of|sums? (?:it |this |the \w+ )?up|captures?|capturing|represents?|representing|covers?|covering|summari[sz]es?|photo essay|across the (?:day|shoot|trip))\b/;
  const TOP=/\b(up top|on top|at the top|to the top|up front|top row|first row)\b/, FOC=/\b(focus\w*|sharp\w*|soft\w*|blur\w*)\b/, PILE=/\b(buckets?|bucketed|piles?|bins?|tiers?|separate\w*|split|divide\w*|sort(?:ed)?|group(?:ed)?|break|organi[sz]e\w*)\b/;
  const KEL=/\b(\d{4,5}) ?(?:k|kelvin)?\b|\b(\d(?:\.\d{1,2})) ?k\b/, AUTO=/\bauto(?:[- ]?(?:edit|tone|adjust|look|correct))?\b/, WBW=/\b(white ?bal\w*|white ?blaa?n\w*|wb|temp(?:erature)?|kelvin|warm\w*|cool\w*)\b/, LOOKW=/\b(adjust\w*|tweak\w*|nudge\w*|tune\w*|accordingly|according)\b/;
  const INC=/\b(?:(?:that|which|and|it|they|also) )*(?:includ(?:es?|ing)|must have|has to have|have to have|needs? to have|featuring|make sure (?:there (?:is|are)|we have|to (?:get|include|have)|it has|you (?:get|include))|with)\b/;
  const STOP='(?=\\s*(?:[;]|\\.\\s|\\.$|,?\\s*(?:and )?(?:then|put|place|move|for the (?:rest|others?)|the (?:rest|others?)|separate|split|group|buckets?|piles|sort|apply|auto|start|give them|use|go from|going from|without|no|but|up top|on top|at the top)\\b|$))';
  const clean=s=>String(s||'').toLowerCase().replace(/[’‘`]/g,"'").replace(/\.{2,}|…/g,' ').replace(/\bend-to-end\b/g,'end to end').replace(/(\d),(\d{3})\b/g,'$1$2').replace(/\s+/g,' ').trim();
  const noun=w=>w.replace(/^(?:(?:the|a|an|some|any|my|our|of|at least|maybe|also|and|photos? of|shots? of|pics? of|photos? with)\s+)+/,'').replace(/\s+(?:in it|in there|too|as well|please|photos?|shots?|pics?|pictures?|ones?)$/,'').trim();
  // "people, two wide shots and the sunset" → [{w:'people',n:1},{w:'wide',n:2},{w:'sunset',n:1}]
  const list=s=>clean(s).split(/\s*(?:,|&|\+|\bplus\b|\band\b)\s*/).map(x=>{ const m=new RegExp('^(?:at least )?'+N+'\\s+(.+)$').exec(x.trim()); const w=noun(m?m[2]:x.trim()); return w&&/[a-z]{3}/.test(w)&&!TOP.test(w)?{w,n:m?num(m[1]):1}:null; }).filter(Boolean);
  const kOf=t=>{ const m=KEL.exec(t); if(!m) return null; const k=m[1]?+m[1]:Math.round(+m[2]*1000); return k>=2500&&k<=10000?k:null; };
  const blank=()=>({n:null,cover:false,must:[],not:[],bucket:null,keep:false,auto:false,K:null,ev:0,who:'all',ban:[],hold:null,unread:[]});

  function read(text,prev){ const t=clean(text); if(!t) return null; if(prev){ const f=follow(t,prev); if(f) return f; }
    const S=blank(), k0=kOf(t), auto=AUTO.test(t), cm=new RegExp('\\b(?:pick|choose|find|get|give me|select|show(?: me)?|keep|best|top|want|need|lets pick|take|grab|pull(?: out)?)\\s+(?:me\\s+|out\\s+|the\\s+|my\\s+|best\\s+|top\\s+|just\\s+|about\\s+|around\\s+)*'+N+'\\b').exec(t)||new RegExp('\\b'+N+'\\s+(?:photos?|shots?|pics?|pictures?|images?|frames?|keepers?)\\s+(?:that|which|to|from|across)\\b').exec(t);
    const n=cm?num(cm[1]):0, cover=COVER.test(t), piles=PILE.test(t)&&FOC.test(t), hasTop=TOP.test(t);
    const set=n>1&&cover, others=/\b(?:rest|others?|remaining|everything else)\b/.test(t), look=auto||(k0!=null&&WBW.test(t));
    if(!(set||(n>1&&hasTop&&(piles||look||INC.test(t)))||(look&&piles))&&!(look&&only(t))) return null;
    if(n>1){ S.n=Math.min(40,n); S.cover=cover||!/\b(?:best|top|sharpest)\b/.test(cm[0]); S.keep=/^keep\b/.test(cm[0])||/\b(?:keep|mark) (?:them|those|these)\b/.test(t);
      let u=t.slice(cm.index); const m=INC.exec(u); if(m){ const r=new RegExp('^\\s*(.*?)'+STOP).exec(u.slice(m.index+m[0].length)); if(r&&!KEL.test(r[1])&&!FOC.test(r[1])) S.must=list(r[1]); }
      const nr=/(?:^|[\s,])(?:without|no|not|skip|leave out|except)\s+(?:any\s+|the\s+)?([a-z][a-z' -]*?)(?=\s*(?:[,.;]|\band\b|\bthen\b|\bput\b|\bup top\b|\bon top\b|\bfor the\b|\bwith\b|$))/g; let x; while((x=nr.exec(u))){ const w=noun(x[1]); if(w&&!AUTO.test(w)) S.not.push(w); } }
    if(piles) S.bucket='focus'; else if(S.n&&others&&PILE.test(t)) S.bucket='focus';
    if(look){ S.auto=auto&&!/\b(?:no|without|not) auto\b/.test(t); S.K=k0; if(k0==null&&/\bwarm\b/.test(t)&&S.auto) S.K=6600; /* "from a warm white balance": the owner's number */ const lk=t.slice(Math.max(0,t.search(AUTO))); S.who=/\b(?:only|just|to|on) the (?:rest|others?)\b/.test(lk)?'rest':S.n&&new RegExp('\\b(?:only|just|to|on) the (?:'+N+'|top|picks?|set)\\b').test(lk)?'top':'all'; }
    return S; }
  // an ask for a look alone runs here only when every word is about the look: "auto on the dunes" names photos, and that is the line's to read
  const only=t=>!t.replace(KEL,' ').replace(AUTO,' ').split(/[^a-z']+/).some(w=>w&&!/^(?:apply|an?|the|all|everything|every|photos?|photo|of|them|it|to|on|and|then|but|from|at|with|going|go|start|starting|set|use|using|give|put|make|please|white|balance\w*|blaance|wb|temp|temperature|k|kelvin|warm|warmer|cool|base|adjust\w*|tweak\w*|nudge\w*|a|little|bit|slightly|accordingly|according|objects?|settings?|scene|subject|light|things?|for|each|one|whole|shoot|look|tone)$/.test(w));

  // a follow-up edits the set on screen; every word must be read, else null and the line takes it as it always did
  function follow(t,prev){ const S=JSON.parse(JSON.stringify(prev)); S.unread=[]; S.hold='all'; let did=false; /* the ten stay as they are: the words change as few of them as they can */ const parts=t.replace(/^(?:no|nope|actually|ok|okay|now|and|also)[,\s]+(?=\S+ \S|\d)/,m=>/^no\b/.test(m)&&!/,/.test(m)?m:'').split(/\s*(?:,|;|\band then\b|\bthen\b|\band\b(?= (?:more|no|less|fewer|warmer|cooler|brighter|darker|swap|make|add|without|\d)))\s*/).filter(Boolean);
    for(const p0 of parts){ const p=p0.replace(/^(?:and|also|now|make (?:it|them|that)|just|give me|show(?: me)?)\s+/,'').replace(/\s+(?:please|instead|photos?|of them)$/,''); let m;
      if((m=new RegExp('^'+N+'$').exec(p))&&num(m[1])>1&&S.n){ const k=Math.min(40,num(m[1])); S.n=k; }
      else if((m=/^(?:(?:from|at|to|base|start(?:ing)? (?:from|at))\s+)?(\d{4,5}|\d\.\d{1,2}) ?k?$/.exec(p))&&kOf(p+(/\./.test(m[1])&&!/k$/.test(p)?'k':''))){ S.K=kOf(p+(/\./.test(m[1])&&!/k$/.test(p)?'k':'')); }
      else if((m=/^(?:(a bit|a little|slightly|much|a lot|way) )?(warmer|cooler|colder|brighter|darker)(?: (a bit|a little|slightly|a lot))?$/.exec(p))){ const a=m[1]||m[3]||'', f=/much|lot|way/.test(a)?2:a?0.5:1, up=/warmer|brighter/.test(m[2])?1:-1; if(/er$/.test(m[2])&&/warm|cool|cold/.test(m[2])) S.K=clampK((S.K||5500)+up*300*f); else S.ev=+(S.ev+up*0.3*f).toFixed(2); }
      else if(/^(?:as shot|white balance as shot|wb as shot)$/.test(p)) S.K=null;
      else if(/^(?:no|without) auto$/.test(p)) S.auto=false; else if(/^(?:with )?auto$/.test(p)) S.auto=true;
      else if(/^(?:no buckets?|one pile|all together|don't split|no piles)$/.test(p)) S.bucket=null; else if(PILE.test(p)&&FOC.test(p)) S.bucket='focus';
      else if((m=/^(?:swap|change|replace|another|different)\s+(?:out\s+)?(?:the\s+|number\s+|#)?(\d{1,2}|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last)(?:st|nd|rd|th)?(?: one)?$/.exec(p))&&prev.top&&prev.top.length){ const i=/^\d/.test(m[1])?+m[1]-1:ORD[m[1]]; const id=prev.top[i<0?prev.top.length-1:i]; if(id==null) return null; S.ban.push(id); S.hold='all'; }
      else if(S.n&&(m=/^(?:no|without|fewer|less|not|lose the|drop the)\s+(?:more\s+)?(.+)$/.exec(p))&&list(m[1]).length){ list(m[1]).forEach(x=>{ S.must=S.must.filter(y=>y.w!==x.w); if(!S.not.includes(x.w)) S.not.push(x.w); }); }
      else if(S.n&&(m=/^(?:more|add|include|another|with|plus)\s+(.+)$/.exec(p))&&list(m[1]).length){ list(m[1]).forEach(x=>{ S.not=S.not.filter(w=>w!==x.w); const o=S.must.find(y=>y.w===x.w), base=Math.max(o?o.n:0,(prev.got||{})[x.w]||0); if(o) o.n=base+Math.max(1,x.n); else S.must.push({w:x.w,n:base+Math.max(1,x.n)}); }); }
      else return null; did=true; } return did?S:null; }

  // what a must-have word means here: a test over the photos, or null when only the picture can say
  const FACE=it=>(it.faces||0)>0||it.people===true, WIDE=/^(?:wide|wide angle|landscapes?|scenery|views?|vistas?|establishing)$/, EDGE={opener:'first',opening:'first',start:'first',closer:'last',closing:'last',ending:'last',finale:'last',end:'last'};
  function test(w,items,ctx){ const ws=w.split(' '); for(const x of ws) if(EDGE[x]){ const r=ws.filter(y=>y!==x).join(' '), T=r?test(r,items,ctx):()=>true; return T?Object.assign(it=>T(it),{edge:EDGE[x]}):null; }
    if(WIDE.test(w)){ const F=items.map(x=>x.fl).filter(x=>x>0).sort((a,b)=>a-b), W=Math.max(28,Math.min(40,F[F.length>>2]||0)); /* no 24 in the bag: the widest quarter, to 40 mm */ return it=>(it.fl>0&&it.fl<=W)||(it.tags||[]).some(x=>/^(?:landscape|scenery|cityscape|horizon|skyline|mountain|desert|valley)$/.test(x)); } if(/^(?:close ?-?ups?|details?|macros?)$/.test(w)) return it=>(it.fl>=85||(it.tags||[]).some(x=>/^(?:close_up|closeup|macro|detail)$/.test(x)))&&!((it.faces||0)>1);
    if(/^(?:people|faces?|friends|crew|everyone|everybody|humans?|persons?)$/.test(w)) return FACE; if(/^(?:groups?|group shots?)$/.test(w)) return it=>(it.faces||0)>=3; if(/^portraits?$/.test(w)) return it=>(it.faces||0)>0&&(it.faces||0)<=2;
    const L=(ctx.found||{})[w]; if(L){ const at=new Map(L.map((id,i)=>[String(id),i])); return Object.assign(it=>at.has(String(it.id)),{rank:it=>1-(at.get(String(it.id))||0)/Math.max(1,L.length)}); }
    try{ const P=LuminaAsk.parse(w+' ',ctx), sc=P.st.scope; if(!P.st.unknown.length&&sc.length&&(!P.st.verb||P.st.verb.k==='show')&&!P.st.sig) return it=>LuminaAsk.matches(it,sc,ctx); }catch(_){} return null; }
  const want=(S,items,ctx)=>[...new Set(S.must.map(x=>x.w).concat(S.not))].filter(w=>!test(w,items,ctx));

  // in focus / a little soft / focus missed / can't tell: the Mac's own verdict first, the frame's detail where there is none. "a little soft" is the weak one
  // (the owner's 150 labels: focus missed holds at 0.80 / 0.91, soft does not), so a photo
  // not measured yet goes by its preview's detail against the shoot's middle photo (it.det): real blur sits far under it (Death Valley, 204 photos: 2 to 3 where the middle is 120),
  // a missed eye does not show there, so the line says how many went by preview
  const SOFT=it=>it.subSharp!=null?it.subSharp<LuminaAsk.JUDGE.soft:it.det!=null?it.det<0.3:null;
  function bucketOf(it){ if(it.focus==='behind'||(it.focus==null&&it.det!=null&&it.det<0.1)) return 2; const s=SOFT(it); if(it.focus==='on') return s?1:0; return s==null?3:s?1:it.focus==null?0:3; }
  const BN=['in focus','a little soft','focus missed','can’t tell'];

  function plan(S,items,ctx){ const N0=items.length, why={}, miss=[], got={}; let top=[];
    const at=new Map(items.map((it,i)=>[it.id,i])), grp=it=>it.stack!=null?'s'+it.stack:it.alike!=null?'a'+it.alike:'i'+it.id;
    if(S.n){ const ban=new Set(S.ban.map(String)), NT=S.not.map(w=>test(w,items,ctx)).filter(Boolean); let pool=items.filter(it=>!it.rmd&&it.mark!=='out'&&!(ctx.under&&ctx.under(it))&&!ban.has(String(it.id))&&!NT.some(f=>f(it)));
      const q=it=>{ const b=bucketOf(it); return [1,0.45,-1,0.2][b]+(it.sharp!=null?it.sharp*0.4:0)+(it.kept?0.8:0)+(it.stars?it.stars*0.15:0)+(it.shut===true?-0.8:0)+(it.hi==='gone'?-0.3:0)+(it.retake?-0.3:0)+(it.lum!=null&&(it.lum<0.06||it.lum>0.94)?-0.4:0); };
      const used=new Set(), n=Math.min(S.n,new Set(pool.map(grp)).size), take=(it,w)=>{ top.push(it); used.add(grp(it)); if(w) why[it.id]=w; }, free=it=>!used.has(grp(it)), prev=new Set((S.hold==='all'?S.top||[]:[]).map(String));
      pool.forEach(it=>{ if(prev.has(String(it.id))&&free(it)) take(it,(S.why||{})[it.id]); });
      // far from what is already in: in time (a share of the shoot per pick), in scene, in what the photo shows
      const tg=it=>new Set((it.tags||[]).concat(FACE(it)?['·face']:[],it.fl?[it.fl<=28?'·wide':it.fl>=85?'·long':'·mid']:[])), TG=new Map(pool.map(it=>[it.id,tg(it)])), gap=Math.max(1,N0/Math.max(1,n));
      const far=it=>{ if(!top.length) return 1; let d=9, s=0, row=0; for(const o of top){ d=Math.min(d,Math.abs(at.get(it.id)-at.get(o.id))/gap); if(it.row!=null&&o.row===it.row) row=1; const A=TG.get(it.id), B=TG.get(o.id)||tg(o); let k=0; A.forEach(x=>{ if(B.has(x)) k++; }); const u=A.size+B.size-k; s=Math.max(s,u?k/u:0); } return Math.min(1,d)*1.4+(row?0:0.5)+(1-s)*0.6; };
      const best=(L,f)=>{ let b=null, v=-1e9; for(const it of L){ if(!free(it)) continue; const x=f(it); if(x>v){ v=x; b=it; } } return b; };
      // one goes out to make room: the weakest of those no must-have needs, the one most like its neighbours first
      const MT=S.must.map(M=>({M,T:test(M.w,items,ctx)})).filter(x=>x.T), drop=keep=>{ let b=-1, v=9e9; top.forEach((it,i)=>{ if(keep&&keep(it)) return; if(MT.some(({M,T})=>!T.edge&&T(it)&&top.filter(T).length<=M.n)||(why[it.id]&&MT.some(({M,T})=>T.edge&&why[it.id]===M.w))) return; const o=top; top=o.filter(x=>x!==it); const x=q(it)*0.8+far(it); top=o; if(x<v){ v=x; b=i; } }); if(b<0) return false; const it=top[b]; top=top.filter(x=>x!==it); used.delete(grp(it)); delete why[it.id]; return true; };
      while(top.length>n) if(!drop()){ const it=top.pop(); used.delete(grp(it)); }
      let lo=-1, hi=1e9; /* an opener opens, a closer closes: nothing of the set before or after it */ for(const M of S.must.slice().sort((a,b)=>{ const e=m=>{ const T=test(m.w,items,ctx); return T&&T.edge?0:1; }; return e(a)-e(b); })){ const T=test(M.w,items,ctx), L=T?pool.filter(T).filter(it=>at.get(it.id)>=lo&&at.get(it.id)<=hi):[]; if(!L.length){ miss.push(M.w); continue; } let have=top.filter(T).length; if(T.edge){ const was=top.find(it=>why[it.id]===M.w), edge=it=>{ if(T.edge==='first') lo=at.get(it.id); else hi=at.get(it.id); }; if(was){ edge(was); continue; } const m=Math.max(1,Math.ceil(pool.length/Math.max(4,n))), E=(T.edge==='first'?L.slice(0,m):L.slice(-m)), it=best(E,q); if(it&&(top.length<n||drop())){ take(it,M.w); edge(it); } continue; }
        while(have<M.n){ const it=best(L,x=>q(x)+far(x)+(T.rank?T.rank(x):0)); if(!it||(top.length>=n&&!drop(T))) break; take(it,M.w); have++; } }
      pool=pool.filter(it=>at.get(it.id)>=lo&&at.get(it.id)<=hi); if(S.cover&&!prev.size){ const m=Math.max(1,Math.ceil(pool.length*0.08)), ends=[pool.slice(0,m),pool.slice(-m)]; ends.forEach((E,i)=>{ if(top.length<n&&!top.some(it=>E.includes(it))){ const it=best(E,q); if(it) take(it,i?'the end':'the start'); } }); }
      while(top.length<n){ const it=best(pool,x=>S.cover?q(x)*0.8+far(x):q(x)); if(!it) break; take(it); }
      top.sort((a,b)=>at.get(a.id)-at.get(b.id)); S.must.forEach(M=>{ const T=test(M.w,items,ctx); if(T) got[M.w]=T.edge?top.filter(it=>why[it.id]===M.w).length:top.filter(T).length; }); ['people'].forEach(w=>{ if(!(w in got)) got[w]=top.filter(FACE).length; }); }
    const T=new Set(top.map(it=>it.id)), rest=items.filter(it=>!T.has(it.id)), bands=[]; if(top.length) bands.push({name:'the '+top.length,ids:top.map(it=>it.id),one:true,loud:true});
    if(S.bucket==='focus'){ const B=[[],[],[],[]]; rest.forEach(it=>B[bucketOf(it)].push(it.id)); B.forEach((ids,i)=>{ if(ids.length) bands.push({name:BN[i],ids,quiet:i===3}); }); } else if(top.length&&rest.length) bands.push({name:'the rest',ids:rest.map(it=>it.id)});
    const byP=S.bucket?rest.filter(it=>it.focus==null&&it.det!=null).length:0, who=S.auto||S.K!=null||S.ev?(S.who==='top'?top:S.who==='rest'?rest:items).map(it=>it.id):[];
    const say=[top.length?top.length+(S.cover?' across the shoot':' up top')+S.must.filter(M=>!miss.includes(M.w)).map(M=>' · '+M.w+(got[M.w]>1?' '+got[M.w]:'')).join(''):'',miss.length?'none seen: '+miss.join(', '):'',S.bucket?'the rest by focus'+(byP?byP===rest.length?' (from previews)':' ('+byP+' from previews)':''):'',S.K!=null||S.auto?(S.auto?'auto':'white balance')+(S.K!=null?' from '+S.K+' K':''):''].filter(Boolean).join(' · ');
    return {top:top.map(it=>it.id),why,got,bands,miss,who,say}; }

  // the look: the base kelvin, moved a little by the photo. st = the preview's means (LuminaCore.autoStats), shot = the camera's own kelvin.
  // Daylight sits within 300 K of the base, half that with people in it (skin goes orange first). Lamp light (the camera set under 4300 K) takes the same step up
  // from where the camera was, not the number itself: 6600 K under a 3000 K lamp is an orange picture.
  function look(S,f,auto){ const L=Object.assign({},S.auto&&auto||{}), shot=f.shot||5500; if(S.ev) L.ev=Math.max(-5,Math.min(5,+(((L.ev||0)+S.ev)).toFixed(2)));
    if(S.K!=null){ let k=S.K; if(shot<4300) k=shot*(S.K/5500); else if(f.st&&f.st.r>0&&f.st.b>0){ const d=Math.max(-300,Math.min(300,Math.log(f.st.b/f.st.r)*600)); k=S.K+(f.people?d*0.5-100:d); } L.wb=clampK(k); } return L; }
  // what it heard, said while he types (no photos touched yet)
  function hear(S){ return [S.n?S.n+(S.cover?' across the shoot':' up top'):'',S.must.map(m=>(m.n>1?m.n+' ':'')+m.w).join(', '),S.not.length?'no '+S.not.join(', '):'',S.bucket?'the rest by focus':'',S.auto||S.K!=null?(S.auto?'auto':'white balance')+(S.K!=null?' from '+S.K+' K':'')+(S.who==='rest'?' on the rest':S.who==='top'?' on the '+(S.n||'set'):''):'',S.ev?(S.ev>0?'+':'−')+Math.abs(S.ev).toFixed(2)+' brightness':''].filter(Boolean).join(' · '); }
  return {read,want,plan,look,hear,bucketOf,BUCKETS:BN};
})();
g.LuminaAsk=LuminaAsk; if(typeof module!=='undefined'&&module.exports) module.exports=LuminaAsk;
})(typeof window!=='undefined'?window:globalThis);
