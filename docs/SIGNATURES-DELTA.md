# Firme d'archivio del delta 2026-12-08 — brief

Ogni personaggio non mitico ha una **firma**: un breve tocco personale (0.4–1.0 s) sopra l'entrata del suo
archetipo (le ragnatele di Spider-Man, i tre artigli di Wolverine, la moneta di Mario, il fumo della sigaretta di
Spike...). I 257 nuovi personaggi non mitici del delta (`scripts/delta/roster-delta-2026-12-08.json`, voci complete
in `src/data/roster.json`) non ne hanno ancora una. Il tuo lavoro è scriverle per il gruppo di archetipi assegnato,
allo stesso livello delle 290 esistenti.

## Prima di scrivere
1. Leggi per intero `src/vfx/signatures/kit.ts` (contratto e strumenti) e `src/vfx/signatures/sets/index.ts`.
2. Per ogni archetipo assegnato leggi per intero il set esistente corrispondente in `src/vfx/signatures/sets/`
   (es. `slash.ts`, `impact.ts`, `aura.ts`, `shadow-frost.ts`, `glitch-cosmic.ts`, `halftone.ts` + `halftone-b.ts`,
   `stealth.ts`, `mech.ts`, `flame.ts`, `lightning.ts`): l'intestazione spiega cosa fa l'archetipo al momento
   della firma (etichetta `sig`) e dove sta la lastra; i suoi helper locali sono il vocabolario visivo da riusare.
3. Elenco dei tuoi personaggi: le voci del roster con quell'archetipo che sono nel delta e non sono mitiche:
   `node -e "const r=require('./src/data/roster.json');const d=new Set(require('./scripts/delta/roster-delta-2026-12-08.json').newCharacters.map(c=>c.id));console.log(r.filter(c=>d.has(c.id)&&c.rarity!=='mythic'&&c.vfx.archetype==='<arch>').map(c=>c.id+' · '+c.name+' · '+c.series+' · '+c.rarity+' · '+c.vfx.primaryColor+'/'+c.vfx.secondaryColor).join('\n'))"`

## Regole
- Un file nuovo per archetipo: `src/vfx/signatures/sets/delta-<archetype>.ts` (stessa struttura dei set esistenti,
  export default di un `SignatureSet` con chiave = id del roster). Registralo in `src/vfx/signatures/sets/index.ts`
  (import + spread nello `SIGNATURES`). Non modificare i set esistenti né il kit.
- Ogni firma è **specifica del personaggio**: arma, potere, oggetto iconico, battuta o gag riconoscibile da un fan
  (Megumin: cerchio magico ed «EXPLOSION!»; Sanji: calcio infuocato Diable Jambe e sigaretta; Jigen: tre colpi di
  Magnum e il cappello; Isabelle: il campanello del municipio e un foglio di appunti). Niente effetti generici
  che andrebbero bene per chiunque. Scala l'ambizione con la rarità (`s.k`): common = un'idea netta, rare = un
  secondo battito, epic = piccolo pezzo di bravura.
- Rispetta alla lettera il CONTRATTO in testa a `kit.ts` (niente movimenti della lastra, solo materiali del kit,
  tutto rimosso entro 1.3 s, SFX extra ≤ 2 e silenziosi, limiti su flash/shake/fov/hit-stop).
- Commenti in inglese, come gli altri set.
- Mai `npm run dev/build/preview` nudi: usa il dev server isolato descritto in `docs/CUTSCENES-DELTA.md`
  (porta 5173, `hmr: false`), lasciato acceso.

## Verifica
```bash
npx tsc --noEmit -p tsconfig.json 2>&1 | grep 'signatures/' || echo OK
# contratto + un fotogramma per entrata al climax della firma (guardali con Read)
node scripts/fx-audit-roster.cjs /tmp/sig/<arch> --only id1,id2,... --workers 2 --shots 0.55,0.75
# singolo personaggio con più fotogrammi
node scripts/fx-snap.cjs <id> /tmp/sig/<id> 300,600,800,1000,1300 --no-audit
```
Lavora a lotti di 6–10 firme: scrivi, typecheck, audit del lotto, guarda i fotogrammi, correggi. L'audit finale del
tuo gruppo deve essere pulito (nessun errore di runtime, nessuna violazione del contratto). Fai un giro di revisione
critica da fan: ogni firma si riconosce? È leggibile nell'inquadratura del tavolo?

## Consegna
Commit per lotto (messaggio in italiano), push sul ramo indicato nell'incarico.
