// In-app changelog ("Nouveautés"), shown in a modal from the library page.
//
// Antechronological order (most recent first), grouped by publication date.
// Each entry's `items` is bilingual: `{ fr: [...], en: [...] }`, same count in
// the same order; `headerMenu.js` (`changelogItems`) picks the array for the
// active language.
//
// DO NOT ADD AN ENTRY HERE BY HAND. A new entry is one file in `changelog.d/`
// at the root of the repo: a file per change is a file that merges cleanly,
// where a line added to the top of this array conflicts with every other pull
// request opened the same day. `scripts/changelog.mjs` has the format, and
// CLAUDE.md ("Changelog in-app") the rule and the bar an entry must clear.

// Written at deploy time from `changelog.d/` — see scripts/changelog.mjs.
// Left empty in the repo: entries already published live in HISTORY below, and
// a snapshot of the pending ones committed here would be exactly the conflict
// the fragments exist to avoid.
const PENDING = [{"date":"2026-12-22","items":{"fr":["Le mode micro entend les accords et les deux mains. Sans clavier MIDI, il suit maintenant tout ce que vous jouez, et plus une note à la fois. Il reste en bêta : une touche peut encore lui échapper dans un passage dense."],"en":["Mic mode hears chords and both hands. Without a MIDI keyboard, it now follows everything you play, no longer one note at a time. It is still in beta: a key can still escape it in a dense passage."]}},{"date":"2026-12-20","items":{"fr":["Mode micro (bêta) : sans clavier MIDI, le bouton « Mode micro » de la page partition écoute votre piano par le microphone. Une note à la fois pour l'instant : les accords ne sont pas encore reconnus.","Les jeux complets par cœur sont classés à part. Ils ne se comparent plus qu’entre eux, dans le classement de fin comme dans l’onglet Progrès, avec leurs coups d’œil sous les temps et un record quand il y en a moins."],"en":["Mic mode (beta): without a MIDI keyboard, the \"Mic mode\" button on the score page listens to your piano through the microphone. One note at a time for now: chords aren't recognised yet.","Full runs by heart are ranked apart. They are now compared only with each other, in the ranking at the end and in the Progress tab, with their peeks under the times and a record when there are fewer."]}},{"date":"2026-12-19","items":{"fr":["La liste des partitions ne défile plus de côté sur iPad. Pour une pièce beaucoup jouée, la date de la dernière séance passe sous les compteurs au lieu d'élargir la liste."],"en":["The score list no longer scrolls sideways on an iPad. For a piece played a lot, the date of the last session goes under the counts instead of widening the list."]}},{"date":"2026-12-16","items":{"fr":["La boucle au métronome reste à votre tempo. Elle s’arrête après 3 passages propres d’affilée, au lieu d’ajouter 5 BPM. Après 3 ratés d’affilée, un bouton propose de ralentir de 5 BPM ; 3 propres vous ramènent alors vers votre tempo."],"en":["The metronome loop stays at your tempo. It ends after 3 clean runs in a row instead of adding 5 BPM. After 3 spoiled in a row, a button offers to slow down by 5 BPM; 3 clean runs then bring you back towards your tempo."]}},{"date":"2026-12-14","items":{"fr":["L’historique d’une partition tient en trois onglets. « À travailler » ouvre sur le prochain statut et les mesures à reprendre, « Progrès » réunit les objectifs et les courbes, « Journal » le jour par jour, une ligne par jour.","Une carte de mémoire et un statut « Par cœur ». L’historique montre chaque mesure se remplir à chaque jour où vous la jouez masquée, sans coup d’œil, fausse note ni trou. Toutes sues, plus trois jeux complets par cœur sur trois jours : la partition passe en Par cœur."],"en":["A piece’s history comes in three tabs. “To work on” opens on the next status and the bars to take up again, “Progress” holds the goals and the charts, “Journal” the day by day, one line a day.","A memory map and a “By heart” status. The history shows each bar filling up with every day you play it masked, with no peek, wrong note or hole. All of them known, plus three full runs by heart on three days: the piece is By heart."]}},{"date":"2026-12-13","items":{"fr":["Par cœur, la mesure ne se dévoile plus trop tôt. Elle attend quatre secondes sans bonne note ; deux fausses touches n’y suffisent plus.","Par cœur, la mesure en cours est surlignée. Vous voyez où vous en êtes sans que les notes se dévoilent. Et toucher une mesure masquée la choisit, au lieu d’ouvrir la fenêtre des doigtés."],"en":["By heart, the bar no longer shows itself too soon. It waits for four seconds without a right note; two wrong keys are no longer enough.","By heart, the current bar is highlighted. You can see where you are without the notes being shown. And tapping a masked bar picks it, instead of opening the fingering window."]}},{"date":"2026-12-12","items":{"fr":["Appuyer sur + ou − ne sélectionne plus le texte. Sur iPad, des pressions répétées ou maintenues pour changer le tempo surlignaient les mots autour."],"en":["Pressing + or − no longer selects text. On the iPad, repeated or held presses to change the tempo highlighted the words around the buttons."]}},{"date":"2026-12-11","items":{"fr":["Le mode Coach est retiré, et l'onglet Libre avec lui. La barre ne garde que les interrupteurs Métronome et Boucle : les deux éteints, c'est le jeu libre. Un renforcement se quitte par le bouton Terminer de son bandeau.","Jouer par cœur. L’interrupteur « Par cœur » masque les notes, portées et barres de mesure gardées. Si vous bloquez, la mesure se dévoile : un coup d’œil, compté, comme celui que demande le bouton du bandeau. La fin de partie dit combien de mesures sont venues de mémoire."],"en":["Coach mode is gone, and the Libre tab with it. The bar keeps the Metronome and Loop switches alone: both off is free play. A reinforcement is left with the Finish button in its band.","Play by heart. The “By heart” switch masks the notes, keeping the staves and bar lines. When you are stuck, the bar shows itself: a peek, counted, like the one the band’s button asks for. The end of a run says how many bars came from memory."]}},{"date":"2026-12-06","items":{"fr":["La barre des modes se réduit à Libre et Coach. En jeu libre, deux interrupteurs remplacent les onglets Entraînement et Strict : Métronome pour jouer au clic, Boucle pour travailler un passage, et les deux ensemble pour une boucle au clic.","Nouveau : le mode Coach mène une séance en trois temps. Le morceau à froid, puis les passages qu'il appelle, travaillés main par main jusqu'au clic, puis le morceau à nouveau, comparé au premier. Chaque étape peut être passée."],"en":["The mode bar comes down to Libre and Coach. In free play, two switches take the place of the Training and Strict tabs: Metronome to play to the click, Loop to work a passage, and both together for a loop to the click.","New: Coach mode leads a session in three steps. The piece played cold, then the passages it calls for, worked hand by hand up to the click, then the piece again, set against the first run. Any step can be skipped."]}},{"date":"2026-12-04","items":{"fr":["Une fiche pour les grands morceaux. Le bouton « À propos » de la partition raconte l'œuvre et son compositeur, et donne des conseils pour la travailler ; une mesure citée se déplie en extrait. Pour commencer : les deux préludes de Bach, Für Elise, Clair de lune et la Gymnopédie n° 1.","La Pathétique de Beethoven est complète. Son premier mouvement, Grave puis Allegro di molto e con brio, rejoint les deux autres. En mode strict, les passages Grave se jouent huit fois plus lentement que l'Allegro."],"en":["A note on the great pieces. The score's About button tells the story of the work and its composer, with tips on practising it; a bar it mentions unfolds as an extract. To start with: Bach's two preludes, Für Elise, Clair de lune and Gymnopédie No. 1.","Beethoven's Pathétique is complete. Its first movement, Grave then Allegro di molto e con brio, joins the other two. In strict mode the Grave passages are played eight times slower than the Allegro."]}},{"date":"2026-12-02","items":{"fr":["Le renforcement tient compte du mode strict. Une fausse note, une note manquée ou une note en retard au métronome lui signale un passage à travailler, et un passage joué proprement au clic compte pour le régler."],"en":["Reinforcement takes strict mode into account. A wrong, missed or late note to the click points it at a passage to work on, and a passage played cleanly to the click counts towards settling it."]}},{"date":"2026-12-01","items":{"fr":["La page Assiduité résume l'année mois par mois. Sous le calendrier, chaque mois donne son temps de pratique, ses jours joués et les morceaux travaillés, chacun avec son temps, ses jours et ses lectures complètes."],"en":["The Consistency page sums up the year month by month. Below the calendar, each month gives its practice time, the days played and the pieces worked, each with its time, days and full playthroughs."]}},{"date":"2026-11-29","items":{"fr":["Le mode strict ralentit pour l'Adagio du prélude en do mineur. La mesure 34 se joue à la moitié du tempo réglé, puis l'Allegro repart au tempo. L'écoute ralentit au même endroit."],"en":["Strict mode slows down for the Adagio of the C minor prelude. Bar 34 is played at half the tempo set, then the Allegro picks it up again. Listening slows down there too."]}},{"date":"2026-11-28","items":{"fr":["Une boucle plus haute que l'écran défile à nouveau. Un passage sur trois systèmes laissait la page sur le premier pendant qu'on jouait le deuxième, le troisième coupé en bas : elle suit maintenant système par système, et ne reste immobile que si tout le passage tient à l'écran.","Arabesque change d'icône. Le clavier laisse la place à un gruppetto, l'ornement en S couché des partitions, sur le bleu de l'app.","Un jeu libre dit à quel tempo il a été joué. À la fin d'une partition jouée en entier, le résultat donne, à côté du temps, le tempo tenu en moyenne, en BPM comme le mode strict : de quoi choisir le tempo du métronome."],"en":["A loop taller than the screen scrolls again. A passage on three systems left the page on the first while the second was played, the third cut off below: it now follows a system at a time, and only stays still when the whole passage fits on screen.","Arabesque has a new icon. The keyboard gives way to a turn, the sideways S ornament of a score, on the app's blue.","A free run says what tempo it was played at. At the end of a piece played through, the result gives, beside the time, the tempo held on average, in BPM as strict mode counts it: something to set the metronome by."]}},{"date":"2026-11-26","items":{"fr":["La fin d’une partie libre s’ouvre sur son temps. Comme en mode strict, les fautes suivent en pastilles, chacune avec les mesures où elle est tombée.","Le menu des réglages, la bibliothèque et la page Données prennent les icônes de la partition : un seul trait, à la place des emoji.","La fin d’une partie en mode strict dit son tempo. Le classement est celui des parties à ce tempo, les autres tempos joués s’affichent dessous avec leur meilleur score, et l’Historique montre le tempo sous la courbe de précision."],"en":["The end of a free run opens on its time. As in strict mode, the faults follow as chips, each with the bars it fell in.","The settings menu, the library and the data page take the score page's icons: one line set instead of emoji.","The end of a strict run names its tempo. The ranking is of the runs at that tempo, the other tempi played are listed below with their best score, and the history shows the tempo under the accuracy chart."]}},{"date":"2026-11-25","items":{"fr":["« À quoi tu penses ? » rejoint le recueil Chansons. La main gauche chante, la main droite lui répond, avec les doigtés et les paroles sous les notes.","Au clic, un passage qui commence en cours de mesure démarre juste après le décompte, sans temps d'attente. Et un passage sur deux systèmes qui tiennent à l'écran ne fait plus défiler la page à chaque reprise.","La fin d'un parcours strict complet ressemble à celle du mode libre. Elle annonce vos records (justesse et fautes à ce tempo, tempo le plus rapide joué propre), les mesures où ça a coincé, le classement des parcours au même tempo et leur courbe.","En mode strict, une note liée passe au vert si la touche est restée enfoncée jusqu'à elle, et au jaune si elle a été lâchée avant. Sans boucle, le bandeau ne prend plus que la hauteur de ses boutons.","La page de partition fait peau neuve. Des icônes nettes remplacent les emoji, le mode strict prend le bleu de l’appli (le rouge ne marque plus que les fautes) et la fin d’un run met le score en avant."],"en":["\"À quoi tu penses ?\" joins the Chansons collection. The left hand sings and the right hand answers, with the fingerings and the words under the notes.","To the click, a passage starting partway into its bar comes in right after the count-in, with no beats to wait through. And a passage across two systems that fit on screen no longer scrolls the page at every go.","The end of a full strict run now looks like free play's. It names your records (accuracy and faults at that tempo, fastest tempo played clean), the bars where it caught, and ranks and charts the runs at the same tempo.","In strict mode, a tied note turns green when its key was held down until it came round, and yellow when it was let go before. With no loop, the band is only as tall as its buttons.","The score page has a new look. Clean icons replace the emoji, strict mode takes the app’s blue (red now only marks mistakes) and the end of a run puts the score up front."]}},{"date":"2026-11-24","items":{"fr":["⏸ met une boucle en pause sans la terminer. ▶ la reprend au tempo et à la série atteints, ⏹ la termine. En mode strict, une fausse note colore aussi en rouge la note visée.","Le renforcement passe au clic. Une fois le passage en place à deux mains, il se joue au métronome : d'abord à 70 % de votre tempo du mode strict, puis à ce tempo. ▶ lance le décompte, et un clic trop rapide ralentit de lui-même."],"en":["⏸ pauses a loop without ending it. ▶ takes it up at the tempo and streak it had reached, ⏹ ends it. In strict mode, a wrong note also turns the note it was meant for red.","Reinforcement goes to the click. Once a passage is in place with both hands, it is played to the metronome: first at 70 % of your strict-mode tempo, then at that tempo. ▶ starts the count-in, and a click that is too fast slows down by itself."]}},{"date":"2026-11-23","items":{"fr":["Les boucles du mode strict comptent comme renforcement. Une mesure jouée trois fois sans faute en boucle compte « renforcée » dans le journal, les notes jouées après la fin du passage ne comptent plus fausses, et le récapitulatif dit pourquoi un passage a échoué.","Le bandeau dit pourquoi un passage a raté. Fausse note, trou ou note hors du clic, avec la mesure et la main : le verdict reste lisible pendant le décompte du passage suivant, et les ronds de l'objectif sont dans le bandeau."],"en":["Strict-mode loops count as reinforcement. A bar played three times without a fault in a loop counts as reinforced in the journal, notes played past the end of the passage no longer count as wrong, and the summary says why a run failed.","The band says why a go went wrong. A wrong note, a hole or a note off the click, with its bar and its hand: the verdict stays up through the next count-in, and the goal's dots are in the band."]}},{"date":"2026-11-22","items":{"fr":["Les partitions sont mieux gravées. Un « cresc. » ou un « rit. » se prolonge en pointillés jusqu'où il s'arrête, et les silences d'une seconde voix se placent de son côté de la portée au lieu de pendre en dessous."],"en":["Scores are engraved better. A \"cresc.\" or \"rit.\" runs on as a dashed line to where it stops, and the rests of a second voice sit on that voice's side of the staff instead of hanging below it."]}},{"date":"2026-11-20","items":{"fr":["Le clic du mode strict bat la mesure. En 6/8 et 12/8 il marque les noires pointées, en 3/8 la mesure ou ses croches, et le premier temps de chaque mesure est accentué. Une anacrouse entre sur son temps après le décompte, au lieu de décaler tous les clics.","Le métronome du mode strict s'entend mieux et bat les croches à tempo lent. Son clic est plus fort et plus aigu, pour passer par-dessus un piano acoustique ; sous ♩ = 60, il marque aussi les croches, plus doucement, et les doubles croches sous ♩ = 30.","En mode strict, la page suit la partition comme en mode libre. Le système joué se cale en haut dès le début du décompte, le suivant reste lisible dessous, et plus rien ne bouge au premier temps."],"en":["The strict-mode click beats the bar. In 6/8 and 12/8 it marks the dotted quarters, in 3/8 the bar or its eighths, and every downbeat is accented. A pickup comes in on its own beat after the count-in, instead of putting every click off the beat.","The strict-mode metronome is easier to hear and counts eighths at slow tempi. Its click is louder and higher, to carry over an acoustic piano; below ♩ = 60 it also marks the eighths, more softly, and the sixteenths below ♩ = 30.","In strict mode, the page follows the score as it does in free mode. The system being played settles at the top as the count-in starts, the next one stays readable below, and nothing moves on the downbeat any more."]}},{"date":"2026-11-19","items":{"fr":["Un doigté sur une note grave d'un accord ne se lit plus comme celui de la note du haut. Tant que celle-ci n'a pas de doigté, il passe sous la portée, près de sa note. À la main gauche, c'est l'inverse."],"en":["A fingering on a lower note of a chord no longer reads as the top note's. While the top note has none, it goes under the staff, next to its note. In the left hand, the other way round."]}},{"date":"2026-11-14","items":{"fr":["Le renforcement guide chaque passage pas à pas. Main droite seule, main gauche seule, les deux ensemble, puis au tempo de vos jeux complets : l’appli règle les mains elle-même, et reprend seule celle qui accroche."],"en":["Reinforcement walks each passage up step by step. Right hand alone, left hand alone, both together, then at the tempo of your full runs: the app sets the hands itself, and takes alone the one that keeps slipping."]}},{"date":"2026-11-13","items":{"fr":["Un seul graphe pour le temps, les fausses notes et les trous. En fin de partie comme dans l'historique, chaque partie a sous la courbe du temps sa barre de fausses notes et sa barre de trous : on voit si aller plus vite a coûté."],"en":["One chart for time, wrong notes and holes. At the end of a piece and in the history, each run has under the play-time curve a bar for its wrong notes and one for its holes: one look tells whether going faster cost anything."]}},{"date":"2026-11-08","items":{"fr":["Les liaisons ne barrent plus les altérations. Une liaison qui aboutit à une note altérée s'arrête après son dièse ou son bémol, et les partitions s'affichent un peu plus vite.","La main qu'on laisse de côté s'estompe. Décochez MD ou MG : la portée de cette main pâlit tout en restant lisible, et celle que vous travaillez ressort."],"en":["Slurs no longer cut through accidentals. A slur that ends on a sharp or flat note now stops clear of the accidental, and scores draw a little faster.","The hand you leave out fades. Untick RH or LH and that hand's staff turns pale while staying readable, so the one you are working stands out."]}},{"date":"2026-11-06","items":{"fr":["Les fausses notes passent en rouge dès la fin de leur mesure. En mode libre, elles n'apparaissaient qu'au bout du morceau : un passage repris à la mesure 6 n'en montrait aucune, ni les hésitations qui allaient avec.","Une touche qui attend l'autre main ne clignote plus en jaune. Elle s'allume en vert pâle, et seulement si elle attend vraiment : on ne la confond plus avec le jaune d'un trou."],"en":["Wrong notes turn red as soon as their bar is over. In free play they only showed at the end of the piece: a passage started over at bar 6 showed none of them, nor the hesitations that went with them.","A key waiting for the other hand no longer flashes yellow. It lights pale green, and only when it really waits, so it is no longer mistaken for the yellow of a hole."]}},{"date":"2026-11-04","items":{"fr":["Les boutons Boucle et Plaqué montrent clairement leur état. Activés, ils sont pleins. Désactivés, ils ne le paraissent plus sous la souris ou le doigt.","La mesure choisie dans l'historique s'affiche. Cliquer sur une mesure à travailler y emmène la page, au lieu de la laisser où elle était.","Le jaune des trous s'efface à la reprise. Les mesures rejouées repartent sans les notes en retard du premier passage, comme elles repartent déjà sans le vert."],"en":["The Loop and Block chords buttons clearly show their state. On, they are filled. Off, they no longer look on under the pointer or a finger.","The bar picked from the history comes into view. Clicking a bar to work on takes the page there, rather than leaving it where it was.","The yellow of a hole clears at a repeat. The bars played again start without the first pass's late notes, as they already start without its green."]}},{"date":"2026-11-03","items":{"fr":["La bibliothèque ne reste plus vide après une mise à jour. Une page prend les fichiers de sa version, et si elle ne démarre pas, elle propose de se recharger et d'envoyer un rapport.","Les fausses notes ont leur graphe. À la fin d'un morceau, leur évolution s'affiche sous celle du temps de jeu, chaque lecture alignée sur son temps.","Une nouvelle étoile se voit. À la fin d'un morceau, elle arrive en grand dans un bandeau à sa couleur, en tête du résultat, au lieu d'une simple ligne de texte.","La recherche trouve les morceaux d'un recueil. Chercher « Fais dodo » sort Chansons, avec le titre trouvé sous son nom, et le lien ouvre cette chanson."],"en":["The library no longer stays blank after an update. A page takes the files of its own version, and one that fails to start offers to reload and to send a report.","Wrong notes get their own chart. At the end of a piece, their trend sits under the play-time one, each run lined up with its time.","A new star stands out. At the end of a piece it lands large in a band of its own colour, at the head of the result, instead of a plain line of text.","Search finds the pieces inside a collection. Looking for \"Fais dodo\" brings up Chansons, with the title it found under its name, and the link opens that song."]}},{"date":"2026-11-02","items":{"fr":["L'historique d'une partition dit ce qui manque et propose des objectifs. Les mesures qui bloquent le statut suivant y sont nommées, à travailler d'un clic, avec des étoiles de justesse et de régularité et le premier jet du jour. La fin d'un jeu annonce la prochaine étoile.","Le renforcement garde ses passages entiers. Deux jonctions voisines se réduisaient à un seul temps ; elles se travaillent maintenant ensemble. Le bandeau de l'entraînement et son bouton 🎹 Plaqué restent visibles quand la partition défile."],"en":["A score's history says what is missing and offers goals. The bars holding back the next status are named, one click from being worked, beside stars for accuracy and steadiness and the day's first go. The end of a run names the next star.","Reinforcement keeps its passages whole. Two neighbouring joins used to shrink to a single beat; they are now worked together. The training band and its 🎹 Plaqué button stay in view as the score scrolls."]}},{"date":"2026-11-01","items":{"fr":["« Do, ré, mi, la perdrix » rejoint le recueil Chansons. La mélodie seule, à la main droite, avec ses deux couplets et les paroles sous les notes.","« La leçon » et « Entraîne-toi » rejoignent le recueil Chansons. Paroles sous les notes, et la seconde, en 6/8, apprend à compter le soupir pointé.","Une lecture complète peut se retirer de l'historique. Une démo jouée sur le profil d'un enfant ne compte plus comme son meilleur temps : dans l'historique du morceau, ouvrez la ligne du jour et supprimez-la."],"en":["\"Do, ré, mi, la perdrix\" joins the Chansons collection. The melody alone, in the right hand, with both verses and the words under the notes.","\"La leçon\" and \"Entraîne-toi\" join the Chansons collection. Words under the notes, and the second, in 6/8, teaches counting the dotted quarter rest.","A full playthrough can be taken out of the history. A demo played on a child's profile no longer counts as their best time: in the score's history, open the day's line and delete it."]}},{"date":"2026-10-31","items":{"fr":["Un passage à renforcer ne commence plus au milieu d'un accord. Si une note jouée avant lui sonne encore, une basse tenue par exemple, il commence là où elle est jouée.","Le temps d'un exercice part de la première note. Les minutes passées à regarder le passage avant de le jouer ne gonflent plus le journal de pratique."],"en":["A passage to reinforce no longer starts in the middle of a chord. If a note struck before it is still sounding, a held bass say, it starts where that note is struck.","A drill is timed from its first note. Minutes spent looking at the passage before playing it no longer pad the practice journal."]}},{"date":"2026-10-30","items":{"fr":["L'appli iPad ne se ferme plus en revenant au premier plan. Si la fenêtre de connexion Bluetooth était restée ouverte, l'appli plantait au moment de la reproposer.","Le plaqué n'est proposé que là où il sert. 🎹 n'apparaît que sur un passage en accords brisés qui tiennent sous la main, et le renforcement le conseille sur ceux où vos jeux complets calent juste après la barre de mesure.","L'entraînement et le renforcement se jouent aussi plaqué. Avec 🎹 Plaqué, chaque temps se joue en un seul accord : la main apprend la position du temps suivant avant de l'enchaîner. Les ronds se gagnent ensuite en jouant le passage tel qu'écrit.","La fin du renforcement compte les premiers essais. Elle dit combien de tours ont réussi du premier coup : c’est cet essai à froid qui montre si un passage est acquis."],"en":["The iPad app no longer closes as it comes back to the foreground. With the Bluetooth pairing window left open, it crashed as it offered it again.","Block chords are offered only where they help. 🎹 shows only on a passage of broken chords each hand can hold, and reinforcement advises it on those where your full runs stall just after the bar line.","Training and reinforcement can be played in block chords. With 🎹 Block chords, each beat is played as one chord: the hand learns the next beat's position before playing through it. Dots are then earned playing the passage as written.","The end of reinforcement counts first tries. It says how many turns came out clean on the first try: that cold try is what shows whether a passage is learnt."]}},{"date":"2026-10-29","items":{"fr":["Le renforcement fait tourner ses passages. Un rond gagné, il passe au suivant et revient au tour d'après : chaque passage se reprend à froid, comme en jeu complet. Il choisit aussi ceux qui vous font perdre le plus de temps."],"en":["Reinforcement takes its passages in turns. Once a dot is earned it moves on to the next and comes back on the following round, so each passage is taken up cold, as in a full run. It also picks the ones that cost you the most time."]}},{"date":"2026-10-26","items":{"fr":["La bibliothèque retrouve son journal au retour d'une partition. Dans l'app iPad, elle pouvait rester sans journal ni temps de pratique jusqu'à ce qu'on quitte l'app.","Le renforcement choisit ses passages d'après vos runs. Les fautes faites pendant le renforcement ne comptent plus dans le classement : elles ramenaient toujours les mêmes passages, devant d'autres qui accrochent à chaque run."],"en":["The library gets its journal back on the way back from a score. In the iPad app, it could stay without its journal or practice times until the app was quit.","Reinforcement picks its passages from your runs. Mistakes made while drilling no longer count towards the ranking: they kept bringing back the same passages, ahead of others that trip you up in every run."]}},{"date":"2026-10-21","items":{"fr":["Une note à surveiller s'entoure. Dans le pavé du doigté, ⭕ Entourer la cercle sur la partition, avec quelques mots pour s'en souvenir (« fa, pas fa♯ »)."],"en":["A note to watch can be circled. In the fingering pad, ⭕ Circle rings it on the score, with a few words to remember it by (\"F, not F♯\")."]}},{"date":"2026-10-20","items":{"fr":["Le renforcement fait travailler le passage qui coince, plus la mesure entière. Il propose le temps où vous avez buté et celui d'avant, ce qui couvre aussi le passage d'une mesure à l'autre."],"en":["Reinforcement drills the passage that sticks, not the whole bar. It offers the beat where you stumbled and the beat before it, which also covers the way from one bar into the next."]}},{"date":"2026-10-18","items":{"fr":["Sur iPad, l’appli propose d’elle-même d’appairer le piano. Si le clavier n’est pas connecté à l’ouverture ou au retour dans l’appli, la fenêtre Bluetooth s’ouvre : il suffit d’allumer le piano.","Le clavier d’aide peut être coupé pour de bon. « Ne plus l’afficher », sur le clavier lui-même, le range au-delà de la journée ; le menu ⚙️ le rappelle quand on veut.","Le renforcement fait travailler les enchaînements. Quand on bute à l'entrée d'une mesure, il propose les deux mesures d'affilée, au lieu de la mesure seule qui ne fait jamais jouer le passage de l'une à l'autre."],"en":["On iPad, the app offers to pair the piano by itself. If the keyboard is not connected when the app opens or comes back, the Bluetooth sheet opens: just turn the piano on.","The helper keyboard can be turned off for good. “Don’t show again”, on the keyboard itself, puts it away beyond the day; the ⚙️ menu brings it back whenever you want.","Reinforcement works on joins. When you stumble on the way into a bar, it offers the two bars together, instead of the bar alone, which never plays the way from one to the other."]}},{"date":"2026-10-17","items":{"fr":["Le filtre « À renforcer » quitte la bibliothèque. Les statuts disent quel morceau travailler ; le renforcement des mesures reste sur la page du morceau.","Les hésitations se voient. En entraînement, une répétition où l'on s'arrête entre deux notes ne remplit plus son point. À la fin d'une répétition ou d'un morceau, les notes jouées en retard restent en orange et les erreurs en rouge, jusqu'à ce qu'on reprenne.","Le renforcement propose aussi les mesures où l'on hésite. Une mesure jouée sans fausse note mais avec un arrêt n'est plus considérée comme acquise."],"en":["The \"To reinforce\" filter leaves the library. The statuses say which piece to work on; reinforcing its bars stays on the piece's page.","Hesitations show. In training, a repetition that stops between two notes no longer fills its dot. At the end of a repetition or a run, notes that came late stay orange and mistakes red, until the player starts again.","Reinforcement also offers the bars where you hesitate. A bar played without a wrong note but with a stop in it no longer counts as secure."]}},{"date":"2026-10-16","items":{"fr":["Les gammes et arpèges de Hanon (n° 39 à 43) entrent dans la bibliothèque. Toutes les gammes majeures et mineures, les gammes chromatiques et les arpèges, écrits en entier, avec un doigté sur chaque note.","Sans Web MIDI (Safari, Firefox), l'avertissement ne revient plus à chaque partition. Fermé une fois, il ne se rouvre que si vous touchez « Connecter clavier MIDI »."],"en":["Hanon's scales and arpeggios (nos. 39 to 43) join the library. Every major and minor scale, the chromatic scales and the arpeggios, written out in full, with a fingering on every note.","Without Web MIDI (Safari, Firefox), the warning no longer comes back at every score. Once closed, it only reopens when you tap “Connect MIDI keyboard”."]}},{"date":"2026-10-12","items":{"fr":["Les partitions sont mieux gravées. Deux voix à une seconde d'écart ne superposent plus leurs notes, comme dans Kind im Einschlummern, une liaison de prolongation relie bien ses deux notes, et un doigté se centre sur sa note sans toucher les hampes voisines."],"en":["Scores are engraved more cleanly. Two voices a second apart no longer draw their notes on top of each other, as in Kind im Einschlummern, a tie joins its own two notes, and a fingering sits centered on its note, clear of the stems beside it."]}},{"date":"2026-10-10","items":{"fr":["Le doigté d'une appoggiature se place bien dès sa saisie. Il ne chevauche plus son altération et ne disparaît plus au doigté suivant."],"en":["A grace note's fingering is placed right as soon as it is entered. It no longer sits on the note's accidental, nor vanishes at the next fingering."]}},{"date":"2026-10-08","items":{"fr":["Écouter suit la main choisie. Avec MD ou MG seule cochée, on n'entend que cette main, et changer de main en cours d'écoute prend effet dès la mesure jouée."],"en":["Listen follows the hand chosen. With only RH or LH ticked, only that hand is heard, and switching hands mid-piece takes effect from the bar being played."]}},{"date":"2026-10-06","items":{"fr":["Les mois du calendrier d'assiduité sont à leur place. Leurs noms glissaient vers la droite au fil de l'année ; les pages Assiduité et Données ont aussi désormais le menu ⚙️, avis compris."],"en":["The consistency calendar's months sit where they belong. Their names drifted right as the year went on; the Consistency and Data pages now also have the ⚙️ menu, feedback included."]}},{"date":"2026-10-04","items":{"fr":["Les liaisons passent au-dessus des doigtés. Une liaison ne finit plus dans le doigté de sa dernière note, ni ne frôle celui d'une note qu'elle couvre, comme dans la Träumerei de Schumann."],"en":["Slurs pass over fingerings. A slur no longer ends in the fingering of its last note, nor grazes that of a note it spans, as in Schumann's Träumerei."]}},{"date":"2026-10-02","items":{"fr":["Un passage commence à sa première bonne note. Ce qui est joué avant, en cherchant la note de départ ou pendant que les résultats du passage précédent sont affichés, ne compte plus ni en fausses notes ni en temps.","Les liaisons ne traversent plus les ligatures. Au-dessus de croches reliées par une barre, comme à la mesure 3 de la Träumerei de Schumann, la liaison part au-dessus de la barre et ne coupe plus les doigtés."],"en":["A run starts with its first right note. What is played before it, looking for the first note or while the last run's results are up, no longer counts in wrong notes or in time.","Slurs no longer cut through beams. Over beamed eighths, like in bar 3 of Schumann's Träumerei, the slur starts above the beam and no longer crosses the fingerings."]}},{"date":"2026-09-30","items":{"fr":["« C'est la bagarre » rejoint le recueil Chansons. Dièses et bécarres se disputent le fa, aux deux mains, paroles sous les notes.","Le clavier à l'écran reste fermé pour la journée. Une fois masqué avec ✕, il ne revient plus, ni à la partition suivante ni au rechargement, jusqu'au lendemain — pour ce profil seulement.","Une pièce porte partout le nom que lui donne la bibliothèque : en haut de la page, sur la partition et dans le journal, qui ne change plus d'orthographe à chaque synchronisation.","Une mesure réussie au renforcement n'est plus proposée à nouveau. Les trois répétitions propres suffisent, même avec une ratée entre elles, comme les points l'indiquent.","Décocher la seule main cochée passe à l'autre. De MD seule, un clic donne MG seule ; avant, passer par « aucune main » renvoyait le curseur à la dernière mesure."],"en":["\"C'est la bagarre\" joins the Chansons collection. Sharps and naturals fight over the F in both hands, with the words under the notes.","The on-screen keyboard stays closed for the day. Once hidden with ✕, it does not come back, on the next score or on a reload, until the next day — for that profile only.","A piece goes by its library name everywhere: at the top of the page, on the sheet and in the journal, which no longer switches spelling at each sync.","A bar completed in reinforcement is no longer offered again. Three clean repetitions are enough, even with a spoiled one among them, as the dots show.","Unticking the only hand ticked switches to the other. From RH alone, one click gives LH alone; going through \"no hand\" used to send the cursor to the last measure."]}},{"date":"2026-09-28","items":{"fr":["Les modes ne se mélangent plus. Après un renforcement quitté en cours de route, l'Entraînement retrouve son bandeau et le choix des mesures, et les notes jouées sous l'onglet strict avant ▶ ne comptent plus comme un passage libre."],"en":["The modes no longer get mixed up. After a reinforcement left part-way, Training gets its band and bar picking back, and notes played under the strict tab before ▶ no longer count as a free run."]}},{"date":"2026-09-27","items":{"fr":["▶ Écouter tient chaque note jusqu'au bout. Une note liée ne s'arrête plus à la barre de mesure, la note d'un mordant n'est plus coupée net, et une trille bat pendant toute la note, comme dans l'Invention n° 4 de Bach.","Les reprises suivent la partition. D.C. al Fine, D.S. al Coda et secondes fois se jouent comme le curseur les montre : « Sur le pont d'Avignon » revient au début jusqu'à Fine, et Waltz of the Flowers ne redemande plus trois mesures déjà jouées."],"en":["▶ Listen holds every note to its end. A tied note no longer stops at the bar line, a mordent's note is no longer cut short, and a trill goes on for the whole note, as in Bach's Invention No. 4.","Repeats follow the score. D.C. al Fine, D.S. al Coda and second endings are played the way the cursor shows them: \"Sur le pont d'Avignon\" goes back to the start and ends at Fine, and Waltz of the Flowers no longer asks again for three bars already played."]}},{"date":"2026-09-25","items":{"fr":["L'Ave Maria de Schubert transcrit par Liszt rejoint la bibliothèque, à côté de l'arrangement simple. Le chant est sur une portée du milieu, partagé entre les deux pouces : chaque note va à la main qu'indique sa hampe, comme Liszt l'écrit.","Les doigtés ne se posent plus sur les ornements. Sur une note ornée reliée à d'autres par une barre, comme le mordant de la mesure 34 du Prélude en do mineur de Bach, le doigté passe au-dessus du signe.","L'historique d'une partition donne les fausses notes de chaque passage. Elles suivent le temps du passage, comme dans la fenêtre de fin de morceau.","Les statuts ne comptent plus les passages à une main. Pour Perfectionnement et Répertoire, une mesure compte quand elle est jouée proprement mains ensemble : un morceau travaillé mains séparées peut redescendre d'un cran.","La Rêverie de Schumann rejoint la bibliothèque. Träumerei, no 7 des Scènes d'enfants, doigtée aux deux mains : vingt-quatre mesures où le chant passe d'une main à l'autre."],"en":["Liszt's transcription of Schubert's Ave Maria joins the library, beside the simple arrangement. The melody sits on a middle staff shared by both thumbs: each note goes to the hand its stem points to, as Liszt wrote it.","Fingerings no longer sit on ornaments. On an ornamented note beamed to others, like the mordent in bar 34 of Bach's C minor Prelude, the fingering now clears the sign.","A score's history gives each run's wrong notes. They follow the run's time, as in the window shown at the end of a piece.","Statuses no longer count one-hand passes. For Perfectionnement and Répertoire, a bar counts once it is played clean with both hands, so a piece worked hands apart may drop back a step.","Schumann's Träumerei joins the library. The seventh of the Scenes from Childhood, fingered for both hands: twenty-four bars of a melody handed from one hand to the other."]}},{"date":"2026-09-24","items":{"fr":["La bibliothèque ne se réveille plus vide. Rouverte le lendemain dans l'app iPad, elle pouvait perdre le statut et le temps de pratique de chaque morceau, et garder le journal de la veille, jusqu'à ce qu'on la recharge.","Un doigté reste sur la note où vous l'avez écrit. Sur certaines partitions, comme la Gnossienne nº 1 ou L'Entertainer, il pouvait réapparaître sur d'autres mesures ou passer d'une main à l'autre. Vos doigtés enregistrés sont repris sans rien perdre."],"en":["The library no longer wakes up empty. Reopened the next day in the iPad app, it could lose every piece's status and practice time, and keep the day before's journal, until it was reloaded.","A fingering stays on the note you wrote it on. On some scores, such as Gnossienne No. 1 or The Entertainer, it could reappear on other measures or jump from one hand to the other. Fingerings you already saved carry over, nothing lost."]}},{"date":"2026-09-23","items":{"fr":["L'écoute joue les arpèges. Un accord marqué d'un signe d'arpège s'égrène de la basse vers l'aigu au lieu d'être plaqué, sur les deux portées d'un seul geste quand les deux mains le portent.","Un clavier vient en aide quand une note ne se trouve pas. Après trois fausses notes, ou huit secondes d'hésitation, un clavier s'affiche sous la partition avec la touche à jouer allumée. Il repart de lui-même quand les notes s'enchaînent, et le ✕ le range.","Les fausses notes d'un morceau joué en libre s'affichent. Le classement de fin indique, à côté de chaque temps, le nombre de fausses notes, et nomme les mesures où elles sont tombées.","Une mesure se choisit sur toute sa hauteur. Quand une main se tait, on peut désormais cliquer sur sa portée pour reprendre à cette mesure.","▶ Écouter joue plus doucement. Le morceau sort maintenant de l'instrument à une nuance piano, sous son propre toucher : plus besoin de baisser le volume avant d'écouter et de le remonter pour jouer.","Le filtre « À renforcer » ne retient plus tous les morceaux joués. Il garde ceux où une mesure accroche au moins deux fois plus souvent que la moyenne du morceau : un morceau fragile partout reste une affaire de lecture, pas de quelques mesures.","Les mesures à renforcer suivent les mains cochées. Main droite seule, seules les mesures ratées main droite sont proposées, et le bouton l'indique ; à deux mains, seules celles ratées à deux mains.","Le verdict d'un playthrough strict survit à une rotation de l'écran. Les notes marquées ne tenaient qu'au dessin de la partition : le moindre changement de largeur les effaçait, et elles ne revenaient plus.","« Sur le chemin de l'école » rejoint le recueil Chansons. Une chanson en sol majeur, où la main droite joue sol, fa dièse, sol, paroles sous les notes."],"en":["Listening plays arpeggios. A chord marked with an arpeggio sign rolls from the bass up instead of being struck at once, across both staves in one sweep when both hands carry it.","A keyboard steps in when a note can't be found. After three wrong notes, or eight seconds of hesitation, a keyboard appears under the score with the key to play lit up. It leaves on its own once the notes flow, and the ✕ puts it away.","Wrong notes in a free run are shown. The end-of-piece ranking gives each time its wrong-note count, and names the bars they fell in.","A measure can be picked across its whole height. When one hand rests, clicking its staff now starts from that measure too.","▶ Écouter plays more softly. The piece now comes out of the instrument at a piano, under your own touch: no more turning the volume down to listen and back up to play.","The \"To reinforce\" filter no longer holds every piece played. It keeps the ones where a bar is fumbled at least twice as often as the piece on average: a piece shaky all over is still a matter of reading, not of a few bars.","Bars to reinforce follow the hands ticked. With the right hand alone, only bars fumbled right-handed are offered, and the button says so; with both hands, only those fumbled with both.","A strict playthrough's verdict survives a screen rotation. The marked notes were held by the drawing of the score alone: the first change of width wiped them, and they never came back.","\"Sur le chemin de l'école\" joins the Chansons collection. A song in G major where the right hand plays G, F sharp, G, with the words under the notes."]}},{"date":"2026-09-22","items":{"fr":["Changer de main recommence la mesure en cours. Recocher la main gauche en milieu de mesure ne réclame plus ses notes déjà passées, et la mesure se rejoue depuis son premier temps, les deux mains ensemble.","La Marche turque de Beethoven entre dans la bibliothèque, dans la transcription pour piano d'Anton Rubinstein — une pièce de concert, en octaves et accords aux deux mains.","Les notes marquées par un playthrough strict s'effacent quand on change de main. Le verdict portait sur les mains jouées : il ne reste plus en rouge sur des notes que la tentative suivante ne demandera pas. Les cases Main droite / Main gauche se figent le temps d'un run."],"en":["Changing hands starts the current measure over. Ticking the left hand back mid-measure no longer asks for the notes it missed, and the measure plays again from its first beat, both hands together.","Beethoven's Turkish March joins the library, in Anton Rubinstein's piano transcription — a concert piece, octaves and chords in both hands.","The notes a strict playthrough marks are cleared when a hand is switched off. The verdict was a verdict on the hands played, and no longer stays red over notes the next attempt will not ask for. The hand boxes are frozen for the length of a run."]}},{"date":"2026-09-21","items":{"fr":["L'Invention n° 1 de Bach rejoint la bibliothèque, doigtée, et vérifiée note à note contre l'édition de la Bach-Gesellschaft.","Un trille sur une note liée se tient jusqu'au bout de la liaison, même quand l'autre main joue. L'Invention n° 4 de Bach en porte deux, écrits en trilles."],"en":["Bach's Invention No. 1 joins the library, fingered, and checked note by note against the Bach-Gesellschaft edition.","A trill on a tied note holds to the end of the tie, even while the other hand plays. Bach's Invention No. 4 has two, now written as trills."]}},{"date":"2026-09-18","items":{"fr":["Les ornements suivent les altérations de la mesure. Un mordant placé après un bécarre descend sur la note bécarre, plus sur celle de l'armure."],"en":["Ornaments follow the accidentals of their measure. A mordent written after a natural dips to the natural note, no longer to the one in the key signature."]}},{"date":"2026-09-16","items":{"fr":["Les ronds du mode entraînement restent visibles. Le défilement automatique les dégage des barres du haut, y compris sur une mesure qui monte loin au-dessus de la portée."],"en":["The training dots stay in view. The autoscroll clears them of the sticky bars, including on a bar that climbs far above the staff."]}},{"date":"2026-09-14","items":{"fr":["Arabesque est sur l'App Store. Sur iPhone et iPad, l'app fait le pont avec le clavier MIDI, en USB comme en Bluetooth."],"en":["Arabesque is on the App Store. On iPhone and iPad, the app bridges to the MIDI keyboard, over USB or Bluetooth."]}},{"date":"2026-09-12","items":{"fr":["« Trompette et tambour » rejoint le recueil Chansons. La main droite sonne la fanfare, la gauche bat le tambour, et les paroles sont écrites sous les notes."],"en":["\"Trompette et tambour\" joins the Chansons collection. The right hand sounds the fanfare, the left beats the drum, and the words sit under the notes."]}},{"date":"2026-09-10","items":{"fr":["Le journal de pratique ne perd plus le titre d'une partition récente. Une synchronisation pouvait la renommer « Sans titre » ; les pièces déjà touchées retrouvent leur nom à la prochaine lecture.","La recherche de la bibliothèque ignore les accents. Taper « burgmuller » trouve Burgmüller, et un tréma en trop ne cache plus rien.","Les notes marquées par un playthrough strict s'effacent quand on choisit un autre passage. Le verdict portait sur le passage joué : il ne reste plus en rouge sur des mesures dont la boucle est sortie."],"en":["The practice journal no longer loses the title of a recently added score. A sync could rename it \"Untitled\"; a piece already hit gets its name back the next time it is played.","The library search ignores accents. Typing \"burgmuller\" finds Burgmüller, and an umlaut too many no longer hides anything.","The notes a strict playthrough marks are cleared when another passage is picked. The verdict was a verdict on the passage played, and no longer stays red over bars the loop has left behind."]}},{"date":"2026-09-09","items":{"fr":["La Ballade de Burgmüller rejoint la bibliothèque. L'étude op. 100 no 15, en ut mineur, doigtée aux deux mains et avec ses reprises.","La Consolation de Burgmüller rejoint la bibliothèque. L'étude op. 100 no 13, doigtée, quarante-deux mesures où la main droite dessine son motif au-dessus d'accords tenus.","L'Harmonie des anges de Burgmüller rejoint la bibliothèque. L'étude op. 100 no 21, doigtée aux deux mains, où l'arpège passe d'une main à l'autre sans qu'on l'entende.","Sur iPad, connecter un clavier ouvre la fenêtre du système. Le bouton « Connecter clavier MIDI » affichait des instructions pour macOS ; il ouvre maintenant l'appairage Bluetooth de l'iPad, et le menu ⚙️ le propose aussi.","Le filtre « À renforcer » oublie les vieilles fautes. Il lisait des compteurs cumulés depuis le premier jour, et un morceau massacré il y a six mois y restait à vie. Il pose maintenant la même question que le mode renforcement : reste-t-il des mesures à retravailler sur les dix dernières séances ?","« Pas joué depuis 7 j » ne rappelle plus les morceaux jamais commencés. Une partition ouverte trente secondes n'a pas de badge, mais revenait quand même dans la liste. Il lui faut désormais une minute de travail, comme pour le badge. Et la carte sous la liste dit ce que le filtre sélectionne."],"en":["Burgmüller's Ballade joins the library. The op. 100 no. 15 study in C minor, fingered for both hands, repeats and all.","Burgmüller's Consolation joins the library. The op. 100 no. 13 study, fingered, forty-two bars of a right-hand figure over held chords.","Burgmüller's Harmony of the Angels joins the library. The op. 100 no. 21 study, fingered for both hands, its arpeggio passing from one to the other unheard.","On iPad, connecting a keyboard opens the system sheet. The \"Connect MIDI keyboard\" button used to show macOS instructions; it now opens the iPad's own Bluetooth pairing, and the ⚙️ menu offers it too.","The \"To reinforce\" filter forgets old mistakes. It read counters adding up from the very first day, so a piece massacred six months ago stayed on the list for ever. It now asks the same question reinforcement mode does: are there bars still worth working on over the last ten sessions?","\"Not played in 7d\" no longer reminds you of pieces you never started. A score opened for thirty seconds carries no badge, yet still came back on the list. It now needs a minute of practice, the same floor as the badge. And the card under the list says what the filter selects."]}},{"date":"2026-09-08","items":{"fr":["Les ornements sont attendus en mode strict. Une note ornée n'était jamais validée, et la jouer comptait pour une fausse note. Le mode demande maintenant la réalisation écrite — mordant, grupetto, trille — dans l'ordre, un trille alternant à volonté. L'ornement omis compte pour une note manquée."],"en":["Ornaments are expected in strict mode. An ornamented note was never validated, and playing it even counted as a wrong note. The mode now asks for the written realization — mordent, turn, trill — in its order, a trill alternating as long as you like. Leaving the ornament out counts as a missed note."]}},{"date":"2026-09-07","items":{"fr":["Le tempo se règle au doigt. Un − et un + encadrent le champ, en mode strict comme à l'écoute : une pression pour un cran de 5 BPM, un appui maintenu pour défiler. Taper la valeur au clavier marche toujours.","Le badge Déchiffrage se mérite. Une partition ouverte et essayée quelques secondes s'affichait déjà comme déchiffrée ; il faut désormais une minute de jeu sur le morceau, le temps affiché juste à côté du badge.","Les filtres de la bibliothèque ne se contredisent plus. « Déchiffrage » puis « Proches du répertoire » répondait par une liste vide : le filtre sur lequel on clique s'applique désormais toujours, en relâchant celui qui l'en empêchait, et chaque compteur annonce ce que le clic va afficher.","La modale de doigté dit sur quelle note elle porte. Son titre affiche le nom de la note cliquée et sa main — « sol♯5 · main droite » — de quoi vérifier d'un coup d'œil, sur une partition dense, que le clic a bien atteint la tête visée.","Chaque profil se synchronise avec le compte. Seul le premier suivait le compte, les autres restaient sur leur appareil. Un profil créé sur l'iPad apparaît maintenant sur le téléphone connecté au même compte, avec son journal, ses statuts et ses doigtés ; supprimé quelque part, il l'est partout.","Le repère de la mesure de départ s'efface pendant un passage strict. Il restait posé sur la mesure choisie longtemps après qu'on l'avait dépassée ; il ne marque plus que le départ du prochain essai, et revient si on arrête le passage."],"en":["The tempo can be set with a thumb. A − and a + now flank the field, in strict mode and while listening: one press moves it by 5 BPM, a held press keeps it moving. Typing the value in still works.","The Sight-reading badge is earned. A score opened and tried for a few seconds already showed up as being sight-read; it now takes a minute of playing on the piece, the time shown right next to the badge.","The library filters no longer contradict each other. \"Sight-reading\" then \"Close to the repertoire\" answered with an empty list: the filter you click now always applies, releasing whichever one stood in its way, and every count says what the click will show.","The fingering pad says which note it is about. Its title now shows the name of the note you clicked and its hand — \"G♯5 · right hand\" — so on a dense score you can see at a glance that the click landed on the head you meant.","Every profile syncs with the account. Only the first one followed it, the others stayed on their device. A profile created on the iPad now shows up on the phone signed in to the same account, with its journal, statuses and fingerings; removed anywhere, it is removed everywhere.","The start-measure marker clears while a strict run plays. It used to sit on the chosen measure long after the player had passed it; it now marks only where the next run begins, and comes back if a run is stopped."]}},{"date":"2026-09-06","items":{"fr":["Les critères du statut suivant, sous la liste. Filtrer la bibliothèque sur Déchiffrage, Perfectionnement ou « Proches du répertoire » affiche maintenant, sous les partitions, ce qu'il faut atteindre pour passer au statut au-dessus.","Un avis part avec l'image de l'écran qu'on avait sous les yeux. Un problème se décrivait mal en mots : la mesure fautive n'a pas de nom, et l'état de la page ne se raconte pas. La fenêtre d'avis joint maintenant une capture, montrée avant l'envoi et retirable d'une case.","Le clavier se connecte tout seul une fois appairé. Sur iPad, l'appairage Bluetooth se fait hors de l'app : au retour, les notes passaient déjà, mais l'en-tête proposait toujours « Connecter clavier MIDI ». L'app écoute maintenant l'arrivée du clavier, et signale aussi bien un débranchement.","▶ Écouter a son propre bandeau. Le morceau écouté se pilotait d'un seul bouton : ▶ depuis le début, ⏹ pour tout arrêter. Un bandeau offre maintenant ⏸ / ▶ pour reprendre à la mesure laissée, le tempo d'écoute modifiable en cours de route, et un clic sur une mesure pour écouter à partir de là.","Travaillez un passage entier en mode entraînement. La sélection ne portait que sur une mesure ; le bouton 🔁 de la barre d'entraînement permet maintenant de cliquer la première puis la dernière mesure d'un passage, qui doit sortir trois fois de suite sans faute — enchaînements et liaisons compris."],"en":["The criteria for the next status, under the list. Filtering the library on Sight-reading, Refining or \"Near repertoire\" now shows, under the scores, what it takes to reach the status above.","Feedback goes out with a picture of the screen you were looking at. A problem was hard to put into words: the offending bar has no name, and the state of the page does not tell itself. The feedback window now attaches a capture, shown before you send and taken back off with a checkbox.","The keyboard connects on its own once paired. On an iPad the Bluetooth pairing happens outside the app: on the way back the notes were already coming through, but the header still offered \"Connect MIDI keyboard\". The app now listens for the keyboard arriving, and reports an unplug just as promptly.","▶ Écouter has a band of its own. The piece being listened to was driven by a single button: ▶ from the top, ⏹ to end it. A band now offers ⏸ / ▶ to pick the piece up at the bar it was left at, the listening tempo changed while it plays, and a click on any bar to hear it from there.","Work a whole passage in training mode. Only one bar could be selected; the 🔁 button in the training band now lets you click a passage's first bar and then its last, and the whole thing has to come out three times in a row without a mistake — the joins and slurs between bars included."]}}]

// Everything already folded out of `changelog.d/`, newest first. Written by
// `node scripts/changelog.mjs fold`, not by hand.
const HISTORY = [
  {
    date: '2026-09-06',
    items: {
      fr: [
        "Douze chansons pour débutants. Une collection « Chansons » reprend note pour note les douze chansons qui closent la méthode de piano pour les 4-7 ans de Sophie Allerme : mêmes tonalités, mêmes doigtés, mains autour du do central.",
      ],
      en: [
        "Twelve songs for beginners. A \"Chansons\" collection carries, note for note, the twelve songs that close Sophie Allerme's piano method for 4-7 year olds: same keys, same fingerings, hands around middle C.",
      ],
    },
  },
  {
    date: '2026-09-06',
    items: {
      fr: [
        "Plusieurs profils sur le même appareil. Chacun a son journal, ses statuts et ses doigtés : ce que l'un joue n'entre pas dans l'historique de l'autre. On les crée dans ⚙️ → Données, et on en change d'un tap sur le prénom en haut de la bibliothèque.",
      ],
      en: [
        "Several profiles on the same device. Each has its own journal, statuses and fingerings: what one plays never lands in the other's history. Create them in ⚙️ → Data, and switch with a tap on the name at the top of the library.",
      ],
    },
  },
  {
    date: '2026-09-05',
    items: {
      fr: [
        "Noter un doigté ne fait plus tomber le mode entraînement. Valider un doigté redessinait la partition, et le mode s'en allait avec elle, répétitions déjà acquises comprises. Entraînement comme renforcement, le travail en cours traverse maintenant l'annotation.",
        "Le mode strict travaille un passage en boucle. Le bouton 🔁 Boucle rejoue le passage délimité par deux clics sur la partition, avec une pause entre deux passages, et fait évoluer le tempo : +5 BPM après trois passages propres, ou 70, 85, 100 et 110 % du tempo dans le désordre. ⏸ arrête et résume les passages joués.",
        "Un passage strict compte comme joué en entier, notes manquées ou pas. Il fallait jusqu'ici n'en manquer aucune — au métronome, autant dire jamais. Un passage joué du début à la fin est maintenant consigné avec son verdict : « 1× en entier (94 % à 55 BPM) · mode strict ».",
        "La modale de fin de passage strict n'écrit plus le score en rouge. 94 % en rouge vif se lisait comme un échec. Le pourcentage est neutre sous 70 %, bleu jusqu'à 90 %, vert au-delà.",
        "Les passages en mode strict ont leur place dans l'historique. Ils étaient consignés comme des passages libres, leur durée — celle du métronome — faussant le classement des temps. Le journal les distingue maintenant, avec leur tempo et leur précision, et leur donne leur propre courbe.",
        "Le décompte du mode strict se voit. Une mesure entière s'écoule entre l'appui sur ▶ et la première note, et rien ne bougeait à l'écran : qui n'entendait pas les clics croyait que rien n'avait démarré. Le bandeau affiche maintenant les temps de la mesure de départ, celui en cours en évidence.",
        "Les doigtés s'annotent au doigt. Sur tablette, il fallait toucher une tête de note large de trois millimètres, et un toucher à côté déplaçait le curseur au lieu d'ouvrir le pavé. Un toucher va maintenant à la tête de note la plus proche ; à la souris, la visée reste au pixel près.",
      ],
      en: [
        "Writing a fingering no longer takes training mode down with it. Validating a fingering redrew the score, and the mode went with it, repetitions already banked included. Training and reinforcement alike, the work under way now survives the annotation.",
        "Strict mode can loop a passage. The 🔁 Loop button replays the passage between two clicked bars, with a pause between runs, and moves the tempo along: +5 BPM after three clean runs, or 70, 85, 100 and 110% of the tempo in random order. ⏸ ends the loop and sums up the runs.",
        "A strict run counts as played in full, missed notes or not. Until now not one note could be missed — to the metronome, that is never. A run played from the top to the end is now filed with its verdict: \"1× in full (94% at 55 BPM) · strict mode\".",
        "The end-of-run modal no longer writes the strict score in red. 94% in bright red read as a fail. The percentage is neutral below 70%, blue up to 90%, green beyond.",
        "Strict-mode runs have their place in the history. They were filed as free runs, their time — the metronome's — skewing the play-time ranking. The journal now tells them apart, with their tempo and their accuracy, and gives them a chart of their own.",
        "The strict-mode count-in can be seen. A whole bar goes by between pressing ▶ and the first note, and nothing moved on screen: anyone who could not hear the clicks thought nothing had started. The band now shows the beats of the count-in bar, the one sounding picked out.",
        'Fingerings can be annotated with a finger. On a tablet you had to hit a notehead three millimetres across, and a tap beside it moved the cursor instead of opening the pad. A tap now goes to the nearest notehead; with a mouse, aiming stays pixel-exact.',
      ],
    },
  },
  {
    date: '2026-09-03',
    items: {
      fr: [
        "▶ Écouter ne fait plus sursauter. L'app appuyait les touches à une nuance forte, bien au-dessus de ce qu'on joue soi-même : le morceau sortait de l'instrument plus fort que sa propre main. Elle joue maintenant un cran en dessous d'un toucher normal, sans jamais toucher au volume de l'instrument.",
        "Les partitions ne sont plus criblées de chiffres. Une cinquantaine de nombres isolés flottaient au-dessus des portées de l'Arabesque, et cinq autres partitions en portaient : des changements de tempo écrits pour la lecture automatique du logiciel de saisie. Les indications réelles restent en place.",
        "Le mode strict compte comme du travail. Un morceau joué en entier au métronome ne laissait aucune trace : ni temps de pratique, ni mesures travaillées. Chaque passage est maintenant enregistré mesure par mesure.",
      ],
      en: [
        "▶ Écouter no longer makes you jump. The app pressed the keys at a forte, well above what you play yourself: the piece came out of the instrument louder than your own hand. It now plays a step below a normal touch, without ever touching the instrument's own volume.",
        'Scores are no longer littered with numbers. Some fifty lone numbers floated above the staves of the Arabesque, and five other scores carried them: tempo changes written for the playback of the software they were typeset in. The real markings stay where they are.',
        'Strict mode now counts as practice. A piece played end to end with the metronome left no trace at all: no practice time, no bars worked. Every run is now recorded bar by bar.',
      ],
    },
  },
  {
    date: '2026-09-02',
    items: {
      fr: [
        "Une fausse note se voit. En mode entraînement, un point ne se remplit que si la mesure est jouée sans faute, mais rien ne signalait la faute : les trois points restaient bloqués sans qu'on comprenne pourquoi. La note attendue s'allume maintenant en rouge, et le point de la répétition en cours aussi.",
      ],
      en: [
        "A wrong note now shows. In training mode a dot only fills when the bar is played without a mistake, but nothing marked the mistake: all three dots stalled with no explanation. The note you owed now lights up red, and so does the dot for the repetition under way.",
      ],
    },
  },
  {
    date: '2026-08-31',
    items: {
      fr: [
        "Sur téléphone, la bibliothèque se lit en deux onglets : Journal et Partitions. Les filtres sont maintenant avec la liste qu'ils filtrent, et le journal s'ouvre en premier sans qu'il faille passer deux semaines de cartes pour atteindre les partitions. Sur grand écran, rien ne change.",
      ],
      en: [
        "On a phone the library reads as two tabs: Journal and Scores. The filters now sit with the list they filter, and the journal opens first without two weeks of cards standing between you and the scores. Nothing changes on a wide screen.",
      ],
    },
  },
  {
    date: '2026-08-30',
    items: {
      fr: [
        "La bibliothèque et le journal de pratique tiennent enfin sur un téléphone. Le tableau des partitions débordait de l'écran et les titres se cassaient sur trois lignes. Chaque partition est maintenant une ligne à elle seule, les filtres se replient derrière un bouton, et un menu déroulant assure le tri.",
        "Le bouton ⚙️ n'est plus hors écran sur un téléphone. La barre du haut d'une partition passe à la ligne au lieu de dépasser.",
        "Le titre gravé au-dessus de la partition s'adapte à la largeur de l'écran. Il était dessiné à taille fixe, donc il occupait le tiers d'un écran de téléphone et repoussait la musique vers le bas.",
      ],
      en: [
        'The library and the practice journal finally fit on a phone. The score table ran off the screen and titles broke over three lines. Each score is now a row of its own, the filters fold behind a button, and a dropdown handles the sorting.',
        'The ⚙️ button is no longer off-screen on a phone. The top bar of a score page wraps instead of overflowing.',
        'The title engraved above the score now scales with the screen. It was drawn at a fixed size, so it took a third of a phone screen and pushed the music down.',
      ],
    },
  },
  {
    date: '2026-08-28',
    items: {
      fr: [
        "Reprendre à une mesure ne saute plus la reprise. Dans un morceau à reprise — les exercices de Hanon —, cliquer sur une mesure repartait en réalité de la deuxième passe, et l'app annonçait la partition terminée sans que la reprise ait été jouée. Le clic repart maintenant de la première passe.",
        "Reprendre le morceau depuis sa première mesure repart vraiment de zéro. Les mesures déjà jouées restaient acquises alors que le chronomètre repartait : deux mesures suffisaient à déclarer la partition terminée, avec un temps absurde en tête du classement. Un saut en arrière garde le crédit du reste.",
      ],
      en: [
        'Restarting at a bar no longer skips the repeat. In a piece with a repeat — a Hanon exercise — clicking a bar actually restarted on the second pass, and the app announced the score finished though the repeat was never played. A click now restarts on the first pass.',
        'Picking the piece up again from its first bar really does start over. The bars already played stayed to the run\'s credit while its clock restarted, so a couple of bars could declare the score finished, with an absurd time topping the ranking. Jumping back mid-piece still keeps the rest.',
      ],
    },
  },
  {
    date: '2026-08-27',
    items: {
      fr: [
        "Jouer d'une seule main ne compte plus comme le morceau joué en entier. Un passage main droite seule reste enregistré et chronométré, mais à part : sa propre ligne dans le journal, sa propre courbe, et un classement qui ne compare que des passages joués des mêmes mains.",
        "L'app fonctionne sans réseau. Tout ce qu'il faut pour ouvrir la bibliothèque et jouer est gardé sur l'appareil, et chaque partition ouverte y reste : un iPad sans wifi travaille normalement. Au passage, l'app démarre nettement plus vite.",
      ],
      en: [
        'Playing with one hand no longer counts as the piece played in full. A right-hand-only run is still recorded and timed, but apart: its own line in the journal, its own chart, and a ranking that only compares runs played with the same hands.',
        'The app works without a network. Everything needed to open the library and play is kept on the device, and every score you open stays there: an iPad with no wifi works as usual. It also makes the app start noticeably faster.',
      ],
    },
  },
  {
    date: '2026-08-26',
    items: {
      fr: [
        "Travailler une main seule ne bute plus sur les mesures que l'autre main tient toute seule : le curseur les traverse. Dans le prélude n° 2 de Bach, la mesure 25 est un silence à la main droite ; elle compte maintenant comme faite, donc une lecture d'une seule main va jusqu'au bout.",
      ],
      en: [
        'Working one hand alone no longer stops at the bars the other hand holds by itself: the cursor crosses them. In Bach\'s Prelude No. 2, bar 25 rests in the right hand; it now counts as done, so a one-hand playthrough runs all the way to the end.',
      ],
    },
  },
  {
    date: '2026-08-24',
    items: {
      fr: [
        'Une page « Assiduité » montre l’année entière, une case par jour : plus vous avez joué ce jour-là, plus la case est foncée. On y lit d’un coup d’œil les semaines tenues et les trous, la série en cours et la meilleure série ; cliquer une case rappelle ce qui a été travaillé.',
        'La page Données permet de supprimer son compte : le compte et toutes les données synchronisées sont effacés de nos serveurs, en deux temps pour éviter le clic malheureux. Les données de cet appareil, elles, restent en place — la sauvegarde dans un fichier, juste au-dessus, sert à les emporter.',
      ],
      en: [
        'A "Consistency" page shows the whole year, one square per day: the longer you played that day, the darker the square. The weeks you kept up and the gaps read at a glance, along with your current and longest streak; clicking a square recalls what you worked on.',
        'The Data page can now delete your account: the account and everything synced under it are erased from our servers, in two steps so no stray tap can do it. This device keeps its own data — the file backup just above is there to take it with you.',
      ],
    },
  },
  {
    date: '2026-08-23',
    items: {
      fr: [
        "Le renforcement n'attend plus une lecture complète du morceau : dès qu'une mesure vous a fait trébucher, le bouton « Renforcer » apparaît. Sur les longues pièces, on travaille le début bien avant d'avoir déchiffré la fin.",
        "Les mesures à renforcer sont choisies sur vos dernières séances et non plus sur la seule dernière lecture : celles qui stagnent — un taux d'erreur qui ne baisse plus d'une séance à l'autre — passent en tête, et une mesure quitte la liste après trois passages propres d'affilée.",
        "Sur la fenêtre de fin de partition, les boutons « Renforcer », « Historique » et « Fermer » restent visibles même avec un long palmarès : c'est désormais la liste des temps qui défile, dans sa colonne, positionnée d'emblée sur le passage que vous venez de jouer.",
      ],
      en: [
        'Reinforcement no longer waits for a full playthrough: the "Reinforce" button shows up as soon as a measure has tripped you up. On long pieces, you work on the opening long before you have sight-read the end.',
        'The measures it suggests come from your recent sessions rather than from the last playthrough alone: the ones that stagnate — an error rate that stops falling from one session to the next — come first, and a measure leaves the list after three clean passes in a row.',
        'On the score-finished window, the "Reinforce", "History" and "Close" buttons stay in view however long your ranking gets: the list of times now scrolls inside its own column, and opens on the run you just played.',
      ],
    },
  },
  {
    date: '2026-08-22',
    items: {
      fr: [
        "L'ouverture d'une partition ne clignote plus. La page affichait tour à tour la carte « Charger un fichier », la barre de modes et le titre « Partition » avant de les remplacer par la vraie partition ; elle montre maintenant un indicateur de chargement, puis le morceau.",
        "Elle s'affiche aussi plus vite : le téléchargement de la partition démarre dès la première ligne de la page au lieu d'attendre que tout le reste soit chargé, les sons du piano ne sont plus téléchargés que si vous cliquez sur « Écouter », et le clavier MIDI se connecte pendant le rendu au lieu de le précéder.",
      ],
      en: [
        'Opening a score no longer flickers. The page used to flash the "Load a file" card, the mode bar and a "Score" placeholder title before swapping in the real score; it now shows a loading indicator, then the piece.',
        'It also appears sooner: the score starts downloading on the page\'s very first line instead of waiting for everything else to load, the piano sounds are only fetched if you press "Listen", and the MIDI keyboard connects while the score renders rather than before it.',
      ],
    },
  },
  {
    date: '2026-08-14',
    items: {
      fr: [
        "Plus de case « Synchronisation automatique » : être connecté suffit. Vos données se synchronisent, et se déconnecter est ce qui arrête tout. La case ne servait plus qu'à laisser croire qu'un compte était actif alors qu'il ne faisait rien.",
        "Les grandes partitions s'affichent nettement plus vite — la Ballade op. 23 se redessine en trois fois moins de temps. C'est aussi sensible à chaque redimensionnement de la fenêtre, qui relance le rendu.",
      ],
      en: [
        'No more "Automatic sync" checkbox: being signed in is enough. Your data syncs, and signing out is what stops it. The checkbox dated from when sync only fired on opening the Data page; all it did was let an account look active while doing nothing.',
        'Large scores display noticeably faster — the Ballade Op. 23 redraws in a third of the time. You feel it on every window resize too, which triggers a fresh render.',
      ],
    },
  },
  {
    date: '2026-08-13',
    items: {
      fr: [
        "Connexion par code : l'e-mail contient désormais un code à 8 chiffres en plus du lien. Le lien connecte le navigateur qui l'ouvre, ce qui ne marche ni dans l'app iPad ni depuis un autre appareil ; le code, lui, fonctionne partout.",
      ],
      en: [
        'Sign in with a code: the email now carries an 8-digit code alongside the link. A link signs in whichever browser opens it, which works neither in the iPad app nor from another device; the code works everywhere.',
      ],
    },
  },
  {
    date: '2026-08-12',
    items: {
      fr: [
        "La synchronisation automatique mérite enfin son nom : une fois activée (Données → Compte), vos données partent et arrivent à la fin de chaque morceau joué, au retour sur l'app et à l'ouverture de la bibliothèque — plus besoin de passer par « Synchroniser maintenant ».",
      ],
      en: [
        'Automatic sync finally deserves its name: once turned on (Data → Account), your data goes up and comes down at the end of each piece you play, when you come back to the app and when the library opens — no more going through "Sync now".',
      ],
    },
  },
  {
    date: '2026-08-04',
    items: {
      fr: [
        "Piano Trainer s'appelle désormais Arabesque. Seul le nom change : vos partitions, vos doigtés et tout votre historique de pratique sont intacts, et l'adresse du site reste la même.",
      ],
      en: [
        'Piano Trainer is now called Arabesque. Only the name changes: your scores, your fingerings and your whole practice history are untouched, and the site address stays the same.',
      ],
    },
  },
  {
    date: '2026-06-24',
    items: {
      fr: [
        "Un menu ⚙️ regroupe désormais le changement de langue, les nouveautés, la gestion des données et l'envoi d'un avis, pour une interface plus épurée.",
        "Vous pouvez envoyer directement un bug, une idée ou une demande de partition via « Avis » (dans le menu ⚙️). Aucun compte requis ; laissez votre e-mail si vous souhaitez une réponse.",
      ],
      en: [
        'A ⚙️ menu now groups the language switch, what’s new, data management and feedback, for a tidier interface.',
        'You can send a bug, an idea or a score request directly via "Feedback" (in the ⚙️ menu). No account needed; leave your email if you\'d like a reply.',
      ],
    },
  },
  {
    date: '2026-06-21',
    items: {
      fr: [
        "En mode écoute, cliquer sur une mesure y déplace directement la lecture — plus besoin de tout réécouter depuis le début.",
      ],
      en: [
        'While listening, clicking a measure jumps playback straight there — no more listening from the top.',
      ],
    },
  },
  {
    date: '2026-06-20',
    items: {
      fr: [
        "Les grupettos différés tombent désormais au bon moment : la note principale est tenue sur le temps, puis l'ornement s'exécute en fin de valeur. Vous pouvez ainsi intercaler les notes de l'autre main entre la note et son grupetto, comme l'exige la partition (par ex. le 2ᵉ mouvement de la Pathétique de Beethoven).",
      ],
      en: [
        "Delayed turns now land at the right moment: the principal note is held on the beat, then the ornament plays at the end of its value. This lets you interleave the other hand's notes between the note and its turn, as the score intends (e.g. the 2nd movement of Beethoven's Pathétique).",
      ],
    },
  },
  {
    date: '2026-06-15',
    items: {
      fr: [
        "Piano Trainer est désormais disponible en anglais. Un sélecteur FR/EN en haut de page bascule toute l'interface ; la langue est détectée automatiquement selon votre navigateur et votre choix est mémorisé. Vos données de pratique ne sont pas affectées.",
      ],
      en: [
        'Piano Trainer is now available in English. An FR/EN switch at the top of the page flips the whole interface; the language is auto-detected from your browser and your choice is remembered. Your practice data is unaffected.',
      ],
    },
  },
  {
    date: '2026-06-12',
    items: {
      fr: [
        "Les 20 premiers exercices du Pianiste virtuose de Hanon rejoignent la bibliothèque, en une seule entrée. Un sélecteur passe d'un exercice à l'autre, et chaque exercice garde son propre historique de pratique.",
      ],
      en: [
        "The first 20 exercises from Hanon's The Virtuoso Pianist join the library, under a single entry. A selector moves from one exercise to the next, and each keeps its own practice history.",
      ],
    },
  },
  {
    date: '2026-06-10',
    items: {
      fr: [
        "Les durées de parcours ne comptent plus les temps morts : quand vous mettez en pause ou êtes interrompu en plein milieu, ce temps est retranché. La comparaison entre vos passages reflète mieux votre progression réelle.",
        "Les fenêtres (résultats, historique, aide…) se ferment désormais avec la touche Échap.",
      ],
      en: [
        "Run durations no longer count idle time: when you pause or get interrupted partway through, that time is subtracted. Comparing your runs now reflects your real progress more accurately.",
        "Dialogs (results, history, help…) can now be closed with the Esc key.",
      ],
    },
  },
  {
    date: '2026-06-07',
    items: {
      fr: [
        "Retour à la bibliothèque depuis le clavier : appuyez sur la touche la plus aiguë du piano pour revenir à la liste des partitions, en conservant les filtres en cours.",
      ],
      en: [
        "Back to the library from the keyboard: press the highest key on the piano to return to the score list, keeping your current filters.",
      ],
    },
  },
  {
    date: '2026-06-05',
    items: {
      fr: [
        "Chargement par glisser-déposer : déposez un fichier MusicXML — y compris les .mxl compressés — directement sur la page pour l'ouvrir, sans passer par le bouton.",
      ],
      en: [
        "Drag-and-drop loading: drop a MusicXML file — including compressed .mxl files — straight onto the page to open it, no button required.",
      ],
    },
  },
  {
    date: '2026-05-28',
    items: {
      fr: [
        "Raccourci « / » : appuyez sur la touche slash pour placer aussitôt le curseur dans la recherche de la bibliothèque.",
      ],
      en: [
        "“/” shortcut: press the slash key to jump the cursor straight into the library search.",
      ],
    },
  },
  {
    date: '2026-05-22',
    items: {
      fr: [
        "Nouveau filtre par période musicale (baroque, classique, romantique, moderne…) dans la bibliothèque.",
      ],
      en: [
        "New filter by musical period (Baroque, Classical, Romantic, Modern…) in the library.",
      ],
    },
  },
  {
    date: '2026-05-21',
    items: {
      fr: [
        "Le statut « répertoire » est plus exigeant : une partition n'y accède qu'après une maîtrise plus solidement démontrée, pour que le répertoire reste un vrai repère.",
      ],
      en: [
        "The “repertoire” status is now more demanding: a score reaches it only after more solidly demonstrated mastery, so that your repertoire stays a meaningful benchmark.",
      ],
    },
  },
  {
    date: '2026-05-20',
    items: {
      fr: [
        "Mode strict plus pratique : les contrôles restent visibles pendant le jeu, un clic sur une mesure définit le point de départ, et le tempo choisi est mémorisé d'une séance à l'autre.",
      ],
      en: [
        "More convenient strict mode: the controls stay visible while you play, clicking a bar sets the starting point, and your chosen tempo is remembered from one session to the next.",
      ],
    },
  },
  {
    date: '2026-05-11',
    items: {
      fr: [
        "Refonte de l'interface : nouveau système de design, pages repensées et modes de jeu unifiés pour une navigation plus claire.",
      ],
      en: [
        "Interface overhaul: a new design system, redesigned pages, and unified play modes for clearer navigation.",
      ],
    },
  },
  {
    date: '2026-05-10',
    items: {
      fr: [
        "Nouveau mode « parcours strict » : jouez la partition du début à la fin au tempo imposé par un métronome, pour mesurer votre régularité plutôt que votre seule justesse.",
      ],
      en: [
        "New “strict run” mode: play the score from start to finish at a tempo set by a metronome, to measure your steadiness rather than just your accuracy.",
      ],
    },
  },
  {
    date: '2026-05-04',
    items: {
      fr: [
        "Graphique d'évolution dans l'historique d'une partition : visualisez la durée de vos parcours au fil des séances pour voir si vous gagnez en aisance.",
      ],
      en: [
        "Progress chart in a score's history: see how your run durations evolve session after session to tell whether you're getting more fluent.",
      ],
    },
  },
  {
    date: '2026-04-10',
    items: {
      fr: [
        "Ouvrez une partition en la jouant : depuis la bibliothèque, jouez les premières notes d'un morceau sur le piano et l'appli l'ouvre automatiquement.",
        "Pédale de sustain prise en compte pendant l'écoute de la partition.",
      ],
      en: [
        "Open a score by playing it: from the library, play a piece's opening notes on the piano and the app opens it automatically.",
        "Sustain pedal taken into account while listening to the score.",
      ],
    },
  },
  {
    date: '2026-03-24',
    items: {
      fr: [
        "Retour à l'accueil en appuyant sur la touche la plus grave du piano (le La0 tout à gauche).",
      ],
      en: [
        "Back to the home page by pressing the lowest key on the piano (the A0 at the far left).",
      ],
    },
  },
  {
    date: '2026-03-19',
    items: {
      fr: [
        "Parcourez la bibliothèque par niveau de travail — déchiffrage, perfectionnement, répertoire — grâce aux pages de statut.",
      ],
      en: [
        "Browse the library by working level — sight-reading, polishing, repertoire — through the status pages.",
      ],
    },
  },
  {
    date: '2026-03-15',
    items: {
      fr: [
        "Curseur et défilement automatique pendant l'écoute : le curseur suit la musique et la page défile toute seule.",
        "Pages compositeur pour parcourir les partitions regroupées par compositeur.",
      ],
      en: [
        "Cursor and auto-scrolling while listening: the cursor follows the music and the page scrolls on its own.",
        "Composer pages to browse scores grouped by composer.",
      ],
    },
  },
  {
    date: '2026-02-21',
    items: {
      fr: [
        "Écoute avec un vrai son de piano : la partition peut désormais être jouée avec un rendu audio réaliste, en plus de l'envoi vers un piano MIDI connecté.",
      ],
      en: [
        "Listen with a real piano sound: the score can now be played with realistic audio, in addition to being sent to a connected MIDI piano.",
      ],
    },
  },
  {
    date: '2026-02-18',
    items: {
      fr: [
        "Reconnaissance des ornements : trilles, mordants, grupettos et appoggiatures sont validés avec une tolérance adaptée lorsque vous les jouez.",
      ],
      en: [
        "Ornament recognition: trills, mordents, turns, and appoggiaturas are validated with a suitable tolerance when you play them.",
      ],
    },
  },
  {
    date: '2026-02-09',
    items: {
      fr: [
        "Aide à la connexion : si aucun clavier n'est détecté, une fenêtre explique comment connecter votre piano selon votre système (macOS, Windows, Linux).",
      ],
      en: [
        "Connection help: if no keyboard is detected, a dialog explains how to connect your piano depending on your system (macOS, Windows, Linux).",
      ],
    },
  },
  {
    date: '2026-02-06',
    items: {
      fr: [
        "Doigtés à plusieurs chiffres pris en charge (par exemple pour les changements de doigt sur une même note).",
      ],
      en: [
        "Multi-digit fingerings supported (for example, finger changes on the same note).",
      ],
    },
  },
  {
    date: '2026-01-30',
    items: {
      fr: [
        "Mode renforcement ciblé : à la fin d'un parcours complet, l'appli vous propose de retravailler précisément les mesures où vous avez fait des erreurs.",
      ],
      en: [
        "Targeted reinforcement mode: at the end of a full run, the app offers to rework precisely the bars where you made mistakes.",
      ],
    },
  },
  {
    date: '2026-01-18',
    items: {
      fr: [
        "Annotation des doigtés : ajoutez vos propres doigtés directement sur la partition. Ils sont sauvegardés et réaffichés à chaque ouverture.",
      ],
      en: [
        "Fingering annotation: add your own fingerings directly on the score. They are saved and shown again every time you open it.",
      ],
    },
  },
  {
    date: '2026-01-15',
    items: {
      fr: [
        "Historique de pratique et journal quotidien : suivez, partition par partition et jour par jour, le temps passé et les mesures travaillées.",
      ],
      en: [
        "Practice history and daily log: track, score by score and day by day, the time spent and the bars worked on.",
      ],
    },
  },
  {
    date: '2026-01-13',
    items: {
      fr: [
        "Sauvegarde de vos données : exportez puis réimportez un fichier contenant vos doigtés, votre historique et votre progression — utile pour changer d'appareil.",
      ],
      en: [
        "Back up your data: export and later re-import a file containing your fingerings, history, and progress — handy when switching devices.",
      ],
    },
  },
  {
    date: '2026-01-10',
    items: {
      fr: [
        "Recherche multi-mots dans la bibliothèque : tapez plusieurs mots (titre et compositeur) pour affiner les résultats.",
      ],
      en: [
        "Multi-word search in the library: type several words (title and composer) to narrow down the results.",
      ],
    },
  },
  {
    date: '2026-01-04',
    items: {
      fr: [
        "Choix de la main à travailler — main droite, main gauche ou les deux — et bouton plein écran pour la partition.",
      ],
      en: [
        "Choose which hand to practice — right hand, left hand, or both — plus a full-screen button for the score.",
      ],
    },
  },
  {
    date: '2026-01-02',
    items: {
      fr: [
        "Bibliothèque de partitions classiques du domaine public, et connexion du clavier via la Web MIDI API (USB ou Bluetooth).",
      ],
      en: [
        "A library of public-domain classical scores, and keyboard connection through the Web MIDI API (USB or Bluetooth).",
      ],
    },
  },
]

// One group per date, newest first, pending items ahead of published ones on a
// date they share. Grouping here rather than in the generator lets `fold`
// prepend a group without a same-date special case, and keeps the modal to one
// heading per day either way.
export function mergeChangelog(pending, history) {
  const byDate = new Map()
  for (const entry of [...pending, ...history]) {
    const group = byDate.get(entry.date) ?? { date: entry.date, items: { fr: [], en: [] } }
    group.items.fr.push(...entry.items.fr)
    group.items.en.push(...entry.items.en)
    byDate.set(entry.date, group)
  }
  return [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date))
}

export const CHANGELOG = mergeChangelog(PENDING, HISTORY)
