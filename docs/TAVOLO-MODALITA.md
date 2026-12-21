# Tavolo 3D delle modalità

Il catalogo presenta le miniature. Quando inizia una partita, `ModeApp` sospende la vetrina e monta [Tabletop](../src/ui/modes/board/Tabletop.ts) nella scena del gioco classico. Condivide la camera, la luce, i materiali, il cassetto dei comandi e il sistema di ispezione. Per le regole e i gesti vedi [Modalità](MODALITA.md).

## Dal turno alla scena

- [Play](../src/ui/modes/Play.ts) prepara una [posizione](../src/ui/modes/board/position.ts) per il posto che sta guardando. Uno spazio sigillato ha identità nulla. Il motore grafico può caricare il ritratto solo quando la carta diventa pubblica per quel posto.
- [Plates](../src/ui/modes/board/Plates.ts) conserva le lastre di `SlabFactory`. Prima assegna quelle che rimangono ferme, poi muove quelle che cambiano sede. Il sigillo del Pacco accompagna la nuova carta fino alla rotazione. Il sigillo di passaggio viene trattato separatamente.
- [Fittings](../src/ui/modes/board/Fittings.ts) monta rastrelliere, pedane, mobili e gettoni. Gli oggetti della [vetrina](../src/ui/modes/cabinet) reagiscono agli eventi della partita. Il numero sul martello e la pila dei crediti si aggiornano anche mentre si prepara un’offerta privata.
- [Caps](../src/ui/modes/board/Caps.ts) costruisce i tasti fisici in tre strati. [Le scritte e i comandi](../src/ui/modes/board/prints.ts) seguono gli oggetti con la stessa proiezione della camera. Sui telefoni il [calcolo dell’inquadratura](../src/ui/modes/board/layout.ts) riserva spazio ai tasti a portata di pollice.
- [Stage](../src/ui/modes/Stage.ts) affida i duelli completi al regista della partita classica. Per quelli rapidi allestisce il verdetto sulle pedane del tavolo. L’esito è già registrato prima di avviare la scena.
- La pressione prolungata, il tasto destro e **I** aprono [l’ispezione](../src/ui/modes/board/Pickup.ts). La lastra passa al controller di gioco e torna sulla sua sede alla chiusura. Una carta del registro fuori campo viene preparata su richiesta.
- [ModeApp](../src/ui/modes/ModeApp.ts) distingue le variazioni della partita dai messaggi di sincronizzazione. Una conferma di un altro partecipante aggiorna le spie durante la presa. Se la stessa carta appare ingrandita al centro e nella mano, il piazzamento conserva la lastra che il giocatore ha effettivamente trascinato anche durante l’attesa del relay.

## Texture e prompt

Le tre immagini originali sono state realizzate con lo strumento integrato **ImageGen** e convertite in WebP per il gioco. I modelli, gli snodi, l’illuminazione, la fisica dei tasti e le traiettorie sono gestiti dal codice 3D. Le texture si caricano da file locali.

### [Medaglia e gettoni](../public/assets/modes/medaglia.webp)

La rosetta si applica ai due dischi della moneta. Il bordo, le scanalature e i riflessi seguono la rotazione del solido.

> Use case: stylized-concept. A production texture for a real 3D mechanical tabletop game. Square 1:1 image of the face of an exquisite die-struck brass medallion. Perfectly orthographic straight-on texture scan from above, an exact flat circle almost touching all four sides, on plain solid black. Precision Industrial Art Deco, 1930s Italian scientific measuring instruments, rich brushed satin champagne gold, deep blackened brass recessed cuts, engraved micro details, straight concentric brass rings, a ring of fine black radial registration marks with four large triangular polished brass compass indices, absolutely mesmerizing repeating spirograph guilloche rosette pattern engraved like currency. A raised central dark midnight blue enamel disk featuring a single bold antique gold angular lightning bolt with two thin nested chevrons, clean machined edges, beautiful restrained geometric symmetry. Strong readable emblem at small size. Even diffuse texture illumination, no perspective, no cast shadow, no sideways view, no external frame, no table, no letters, words, numerals, signatures, gradients outside the coin or watermarks.

### [Sigillo delle carte coperte](../public/assets/modes/sigillo.webp)

Le due facce della lastra iniziale condividono la stessa incisione.

> Use case: stylized-concept. A game-ready albedo map for the back face of a sealed collectible card in a 3D Italian mechanical tabletop game. Portrait aspect ratio 5:8. Flat rectangular texture filled edge to edge, absolutely orthographic and straight-on, artwork follows ALL four edges closely. Cool petrol blue to ink black enamel field with a sumptuous symmetrical stamped gold border of parallel racetrack lines, fine engraved Art Deco industrial vault geometric ornamentation, guilloche etching, tiny registration ticks. Centrepiece is a beautifully sculpted burnished brass circular vault dial with a deep dark keyhole silhouette GIGANTIC in the centre, simple unmistakable lock motif occupying the middle 55 percent height, slim vivid electric turquoise enamel concentric inlays in the dial. Heavy relief allied with elegant Swiss precision. Strong masculine design like a master craftsman banknote engraving. Bottom and top ornaments perfectly mirrored. Edge to edge design with no visible outside space whatsoever. Diffuse neutral lighting, high contrast, no perspective, no background, no environment, no shadow behind card, no hands, no tilt, no text, no letters, no watermark, no symbols other than the keyhole. This is the perfectly flat scan of the full single face.

### [Intarsio dei supporti](../public/assets/modes/intarsio.webp)

Le pedane e l’alloggiamento davanti al piedistallo condividono la mappa. Lo smalto riceve la tinta della modalità.

> Use case: stylized-concept. A precision game asset for actual 3D geometry. Produce the orthographic albedo map of ONE dark, rectilinear, 5:4 landscape inlaid instrument panel. Perfectly head-on full bleed borderless texture. Intricate Italian Art Deco 1930s precision instrument decoration: black-on-black satin lacquer ground with ultra fine parallel engine-turned curved guilloché lines forming symmetrical interlacing waves. The center 65% is dark near-black subtle texture, continuous, calm, low contrast, with no central object. Luxurious fine champagne brass filigree fan details at the four corners, restrained symmetrical interlocking stepped angular bright brushed brass lines confined to OUTER 12% top bottom left right. At the middle of each of the 4 edges, a tiny angular polished golden chevron index pointing inwards. Hairline bright gold inset keyline close to all sides. Dense microscopic engraving, pleasing sharp edges. Like the flat inner lining of an extraordinary historic collector's presentation case, geometric machine age decoration, midnight gray and pale brass only. Fill to every edge. No text, logo, writing, numbers, emblems, screws, shapes in the center, light reflections, dramatic lighting, cast shadows, mockup, separate items, horizon, surface or background. No perspective. Just the perfectly flat scan of the single full rectangular decorated sheet itself.
