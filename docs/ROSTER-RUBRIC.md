# VERSUS // ARCHIVE — Rubrica delle statistiche

Le [602 valutazioni con fonti](ROSTER-BALANCE.md) usano una scala compressa da 1 a 100 per ognuna delle sette categorie.
I numeri misurano il contributo a un duello di categoria. Un punto in più o in meno può cambiare il risultato dopo i bonus.

## Come assegnare i voti

1. **Fissa la versione.** Parti da serie, nome e fascicolo. Scegli la forma riconoscibile che spiega le capacità mostrate, con i suoi limiti. Per esempio, Goku padroneggia l’Ultra Istinto e Superman è la versione ordinaria di Clark Kent. Non sommare versioni incompatibili o potenziamenti presi da universi alternativi.
2. **Cerca un riscontro.** Identifica un’impresa, una tecnica o un limite e confrontali prima con i rivali della stessa serie, poi con i riferimenti qui sotto. I riferimenti indicano ordini di grandezza. Uno scarto di qualche punto distingue personaggi vicini.
3. **Separa gli effetti.** Il teletrasporto può sorprendere un avversario, ma il controllo dello spazio vale soprattutto in HAX. Una barriera che devia un attacco e la capacità di sopravvivere quando cede sono due cose diverse. Evita di premiare tre volte la stessa impresa.
4. **Considera il costo.** L’equipaggiamento abituale conta, così come le condizioni di attivazione, il recupero e il bisogno di risorse. Se una tecnica esaurisce l’utilizzatore, la potenza può essere alta anche con poca resistenza.
5. **Verifica il ruolo nel draft.** Cerca almeno una scelta motivata e confrontala con le alternative della stessa rarità. Un voto alto ha bisogno di una ragione anche se la carta è Mythic. Per i personaggi comici, reputazione e fortuna eccezionali incidono su CAP e HAX. Il danno fisico richiede un’impresa concreta.
6. **Rispetta il contratto.** Il [validatore](../scripts/validate-roster.mjs) controlla i sette interi, la somma e le debolezze. Se una fascia obbliga a comprimere una capacità, specifica la versione scelta e la priorità nel confronto. L’overall viene calcolato in [roster.ts](../src/data/roster.ts) arrotondando la media dei sette valori.

| Rarità | Somma ammessa | Minimo fra le sette stat | Ruolo tipico |
|---|---:|---:|---|
| Cult (`common`) | 220–385 | libero | Specialista, umano d’élite o icona comica |
| Rare | 360–475 | libero | Una specialità affidabile con alternative |
| Epic | 445–565 | ≤ 55 | Più ruoli forti e una vulnerabilità |
| Mythic | 535–655 | ≤ 60 | Capacità eccezionali con almeno un limite |

## Riferimenti per categoria

Ogni colonna contiene esempi del roster attuale, con i valori base prima di sinergie, capitano e modificatori.

| Statistica | Fascia bassa | Fascia intermedia | Fascia alta | Vertice |
|---|---|---|---|---|
| **PWR** · forza e danno diretto | King 5, Light 16 | Batman 39, Spider-Man 65 | Megumin 84, Goku 98 | Saitama e Galactus 100 |
| **SPD** · spostamenti, riflessi e iniziativa | GLaDOS 9, Anya 21 | Arthur Morgan 54, Thorfinn 68 | Zenitsu 87, Killua 92 | Flash, Reverse-Flash e Sonic 100 |
| **HAX** · capacità di aggirare le difese | Mumen Rider 1, Levi 8 | Batman 27, Megumin 48 | Frieren 89, Gojo 99 | Giorno, Scarlet Witch e Alien X 100 |
| **DUR** · tenuta, rigenerazione e stamina | Sans 1, Megumin 15 | Tracer 30, Batman 60 | Guts 90, Wolverine 98 | Hulk, Saitama e Alucard di Hellsing 100 |
| **BIQ** · strategia, scienza e giudizio tattico | Homer 10, Hulk 19 | Goku 68, Gaara 68 | Light 97, Lelouch 99 | Batman, Senku e Doctor Doom 100 |
| **SKL** · tecnica, controllo di armi e precisione | Anya 9, King 12 | Light 29, Saitama 60 | Usopp 92, Levi 98 | Vergil, Yoriichi e Isshin 100 |
| **CAP** · leadership, carisma e interventi decisivi | Manhattan 19, Hisoka 19 | Geralt 48, Spider-Man 71 | Mumen Rider 97, Erwin 98 | All Might, Luffy e Captain America 100 |

## Esempi di confronto

- **Potenza e resistenza.** Megumin investe tutto in Explosion. La capacità di reggere un secondo scambio è scarsa anche quando il primo colpo devasta il campo.
- **Velocità e difesa.** La sabbia di Gaara può intercettare un colpo mentre lui resta fermo. Rock Lee ha invece bisogno di scatto e precisione per entrare nella guardia.
- **Intelligenza e maestria.** Shikamaru vince con la preparazione. Il tiro di Usopp richiede soprattutto precisione. Un buon piano e la sua esecuzione possono appartenere a due compagni diversi.
- **Rarità e specializzazione.** Sans può schivare una sequenza intera, ma ha un solo punto di resistenza. Un capitano Cult come Erwin può superare molti Mythic nel suo ruolo.

## Verifiche dopo una modifica

Esegui `npm run validate:roster`, poi `node scripts/sim-balance.mjs 20000 --details`. Controlla i risultati per rarità, per modificatore e per provenienza. Un basso tasso di vittorie può dipendere anche dalla scelta della CPU, dai tag o dagli slot già occupati.
Le modifiche ai punteggi possono cambiare il mazzo estratto a parità di seme. Quando due versioni diventano incompatibili, aggiorna [il protocollo online](../src/net/protocol.ts) e i relativi test.
