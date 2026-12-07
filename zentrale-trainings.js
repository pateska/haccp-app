'use strict';
// HACCP Zentrale - starting texts for the three trainings, written along the Austrian rules as of 2026:
// - VO (EG) 852/2004 Anhang II Kap. VIII and XII (personal hygiene, training), LMSVG
// - Leitlinie zur Sicherung der gesundheitlichen Anforderungen an Personen beim Umgang mit Lebensmitteln
//   (BMG, Belehrung at entry and yearly)
// - WKO "Hygiene im Gastgewerbe" (2025): yearly staff training, records kept at least 3 years
// - Allergeninformationsverordnung (AIVO, BGBl. II 175/2014, § 3) and Leitlinie Personalschulung
//   Allergeninformation (Codex): trained staff give oral allergen information, the training is documented
// The owner still checks and adapts them in the Zentrale (own temperatures, own contact person).
// Format: "# " heading, "- " list item, empty line = new paragraph.

const HYGIENE_DE = `Diese Schulung ist mindestens einmal im Jahr zu wiederholen (VO (EG) 852/2004, Anhang II Kapitel XII). Sie enthält auch die jährliche Belehrung nach der Leitlinie zur Sicherung der gesundheitlichen Anforderungen an Personen beim Umgang mit Lebensmitteln. Mit deiner Unterschrift bestätigst du, dass du den Inhalt gelesen und verstanden hast. Frag bei Unklarheiten sofort nach.

# Gefahren für Lebensmittel
- Biologisch: Bakterien (z. B. Salmonellen, Listerien, E. coli), Viren (z. B. Noroviren), Schimmel und Schädlinge.
- Chemisch: Reinigungs- und Desinfektionsmittel, Schädlingsbekämpfungsmittel, Schmiermittel.
- Physikalisch: Glas, Metall, Holz, Kunststoff, Schmuck, Haare.
- Allergene: siehe eigene Allergenschulung.

# Gesundheit und Tätigkeitshindernisse
Du darfst nicht mit Lebensmitteln arbeiten, wenn bei dir einer der folgenden Punkte zutrifft oder der Verdacht besteht:
- Durchfall und/oder Erbrechen, auch ohne bekannte Ursache (z. B. Noroviren, Salmonellen, Campylobacter, Shigellen, Typhus, Paratyphus, Cholera, Yersinien, EHEC).
- Infizierte oder eitrige Wunden oder Hauterkrankungen an Händen, Armen, Hals oder Kopf, die sich nicht sicher abdecken lassen.
- Ansteckende Tuberkulose (z. B. länger anhaltender Husten).
- Gelbsucht oder Hepatitis A/E.

In diesen Fällen sofort die Leitung informieren und einen Arzt aufsuchen. Ob du wieder arbeiten darfst, entscheidet der Arzt, nicht du selbst. Das gilt auch nach einer Reise mit Durchfallerkrankung.

# Händehygiene
Hände und Unterarme mit Flüssigseife waschen, mit Einweghandtüchern trocknen und danach desinfizieren:
- vor Arbeitsbeginn und nach jeder Pause,
- nach dem WC,
- nach dem Umgang mit rohem Fleisch, Geflügel, Fisch oder rohen Eiern,
- nach Abfall, Reinigungsarbeiten, Geld oder Kartons,
- nach Naseputzen, Husten oder Niesen,
- vor jedem neuen Arbeitsschritt.

Handschuhe ersetzen das Händewaschen nicht. Wechsle sie so oft, wie du sonst die Hände waschen würdest. Wunden mit einem farbigen, wasserfesten Pflaster abdecken und einen Handschuh darüber tragen.

# Kleidung und Verhalten
- Saubere, helle Arbeitskleidung, die die Privatkleidung bedeckt, täglich wechseln. Arbeitskleidung nicht auf dem Weg zur Arbeit tragen.
- Kopfbedeckung, die die Haare vollständig bedeckt.
- Kein Schmuck an Händen und Unterarmen, keine Uhr, keine Piercings im Gesicht, die herausfallen können. Fingernägel kurz, sauber, ohne Lack, keine künstlichen Nägel oder Wimpern.
- Schürze bzw. Arbeitsmantel vor dem WC-Besuch ablegen.
- In der Küche nicht rauchen, dampfen, essen oder Kaugummi kauen. Private Lebensmittel und Getränke nicht in der Küche aufbewahren.
- Nicht über Lebensmittel husten oder niesen. Besucher und Handwerker nur mit Schutzkleidung in die Küche.

# Temperaturen und Kühlkette
- Kühlgeräte: höchstens 4 °C (Grenzwert 7 °C). Frischer Fisch und Hackfleisch 0 bis 2 °C.
- Tiefkühler: −18 °C oder kälter (Grenzwert −15 °C).
- Die Temperaturen werden täglich in der App eingetragen. Liegt ein Wert außerhalb, sofort eine Maßnahme wählen und die Leitung informieren.
- Wareneingang: Kühlware höchstens 7 °C, Tiefkühlware höchstens −15 °C, Verpackung unbeschädigt, Haltbarkeit ausreichend. Sonst Ware zurückweisen.
- Erhitzen: Kerntemperatur mindestens 75 °C. Wiedererhitzen ebenfalls auf mindestens 75 °C.
- Heißhalten: mindestens 70 °C und höchstens 3 Stunden.
- Abkühlen: schnell, so dass die Speise in höchstens 2 Stunden unter 10 °C liegt, dann sofort kühlen.
- Auftauen im Kühlschrank in einem eigenen Behälter. Aufgetaute Ware nicht wieder einfrieren.

# Kennzeichnung und Haltbarkeit
- Jedes geöffnete, aufgetaute, eingefrorene oder selbst hergestellte Produkt bekommt sofort ein Etikett aus der App.
- Was zuerst abläuft, wird zuerst verwendet (first expired, first out).
- Abgelaufene oder zweifelhafte Ware nicht verwenden. Sie wird entsorgt und in der App als „Entsorgt“ markiert.

# Kreuzkontamination vermeiden
- Rohes und Verzehrfertiges getrennt lagern und verarbeiten. Rohe tierische Lebensmittel immer unten im Kühlschrank.
- Getrennte Bretter (siehe Farbcode) und Messer für rohes Fleisch, Geflügel und Fisch, danach sofort reinigen.
- Lebensmittel immer abgedeckt lagern, nie direkt auf dem Boden.

# Farbcode der Schneidbretter
Jede Lebensmittelgruppe hat ihre eigene Brettfarbe. So kommen Keime von rohen Lebensmitteln nicht auf verzehrfertige Speisen:
- Rot: rohes Fleisch (Rind, Schwein, Lamm)
- Gelb: rohes Geflügel
- Blau: roher Fisch und Meeresfrüchte
- Grün: Obst, Gemüse, Salat und Kräuter
- Braun: gegartes Fleisch und Wurst (Schinken, Salami)
- Weiß: Brot, Teig, Käse und Milchprodukte

Bretter nach jeder Verwendung reinigen. Tief eingeschnittene oder beschädigte Bretter austauschen. Auch Messer nach jedem Wechsel der Lebensmittelgruppe reinigen.

# Reinigung, Schädlinge, Abfall
- Nach dem Reinigungsplan arbeiten und jede erledigte Aufgabe in der App bestätigen.
- Erst reinigen, dann desinfizieren. Mittel nach Anleitung dosieren und getrennt von Lebensmitteln lagern.
- Schädlinge oder Spuren (Kot, Fraßspuren, tote Insekten) sofort der Leitung melden.
- Abfall in geschlossenen Behältern sammeln und regelmäßig hinausbringen.

# Wenn etwas schiefgeht
Fehler passieren. Wichtig ist, dass du sie sofort meldest: falsche Temperatur, abgelaufene Ware, Glasbruch, Fremdkörper, Verdacht auf Allergenkontakt oder Beschwerde eines Gastes. Die Leitung entscheidet, was mit der Ware passiert, und hält es fest.

# Eigenkontrolle (HACCP)
Wir kontrollieren uns selbst: Temperaturen, Etiketten, Reinigung und Schulungen werden in der App aufgezeichnet. Diese Aufzeichnungen zeigen der Lebensmittelaufsicht, dass wir sicher arbeiten. Sie werden mindestens drei Jahre aufbewahrt. Trag deshalb nur ein, was du wirklich geprüft oder gemacht hast.

# Bestätigung
Ich wurde über die Tätigkeitshindernisse belehrt und verpflichte mich, die Leitung sofort zu informieren, wenn einer der genannten Punkte bei mir auftritt. Ich habe eine Kopie der Leitlinie bzw. dieses Merkblatts erhalten oder kann sie jederzeit in der App nachlesen.`;

const HYGIENE_EN = `This training must be repeated at least once a year (Regulation (EC) 852/2004, Annex II Chapter XII). It also contains the yearly instruction under the Austrian guideline on health requirements for people handling food. With your signature you confirm that you have read and understood the content. Ask straight away if anything is unclear.

# Hazards to food
- Biological: bacteria (e.g. salmonella, listeria, E. coli), viruses (e.g. norovirus), mould and pests.
- Chemical: cleaning agents and disinfectants, pest control products, lubricants.
- Physical: glass, metal, wood, plastic, jewellery, hair.
- Allergens: see the separate allergen training.

# Health and reasons you must not work
You must not work with food if any of the following applies to you, or is suspected:
- Diarrhoea and/or vomiting, even without a known cause (e.g. norovirus, salmonella, campylobacter, shigella, typhoid, paratyphoid, cholera, yersinia, EHEC).
- Infected or festering wounds or skin conditions on hands, arms, neck or head that cannot be covered safely.
- Infectious tuberculosis (e.g. a cough that lasts a long time).
- Jaundice or hepatitis A/E.

In these cases inform the manager at once and see a doctor. The doctor decides when you may work again, not you. This also applies after a trip during which you had diarrhoea.

# Hand hygiene
Wash hands and forearms with liquid soap, dry them with single-use towels, then disinfect:
- before starting work and after every break,
- after using the toilet,
- after handling raw meat, poultry, fish or raw eggs,
- after waste, cleaning, money or cardboard,
- after blowing your nose, coughing or sneezing,
- before every new task.

Gloves do not replace hand washing. Change them as often as you would otherwise wash your hands. Cover wounds with a coloured, waterproof plaster and wear a glove over it.

# Clothing and behaviour
- Clean, light-coloured work clothes that cover your own clothes, changed every day. Do not wear them on the way to work.
- A head covering that covers all your hair.
- No jewellery on hands and forearms, no watch, no facial piercings that could fall out. Nails short, clean and unpolished, no artificial nails or eyelashes.
- Take off your apron or work coat before going to the toilet.
- Do not smoke, vape, eat or chew gum in the kitchen. Do not keep private food or drinks in the kitchen.
- Do not cough or sneeze over food. Visitors and tradespeople only enter the kitchen in protective clothing.

# Temperatures and cold chain
- Fridges: 4 °C at most (limit 7 °C). Fresh fish and minced meat 0 to 2 °C.
- Freezers: −18 °C or colder (limit −15 °C).
- Temperatures are recorded in the app every day. If a value is out of range, choose an action straight away and inform the manager.
- Goods in: chilled goods 7 °C at most, frozen goods −15 °C at most, packaging undamaged, enough shelf life left. Otherwise refuse the goods.
- Cooking: core temperature at least 75 °C. Reheating also to at least 75 °C.
- Hot holding: at least 70 °C and for 3 hours at most.
- Cooling: fast, so the food is below 10 °C within 2 hours at most, then chill it straight away.
- Thaw in the fridge in a separate container. Never refreeze thawed food.

# Labels and shelf life
- Every opened, thawed, frozen or home-made product gets a label from the app straight away.
- What expires first is used first (first expired, first out).
- Do not use expired or doubtful food. It is thrown away and marked as "Entsorgt" (discarded) in the app.

# Avoiding cross-contamination
- Store and prepare raw and ready-to-eat food separately. Raw animal products always go on the bottom shelf of the fridge.
- Separate boards (see colour code) and knives for raw meat, poultry and fish; clean them immediately afterwards.
- Always store food covered, never directly on the floor.

# Cutting board colour code
Each food group has its own board colour. This keeps germs from raw food away from ready-to-eat food:
- Red: raw meat (beef, pork, lamb)
- Yellow: raw poultry
- Blue: raw fish and seafood
- Green: fruit, vegetables, salad and herbs
- Brown: cooked meat and cold cuts (ham, salami)
- White: bread, dough, cheese and dairy

Clean boards after every use. Replace boards with deep cuts or damage. Also clean knives every time you change food group.

# Cleaning, pests, waste
- Follow the cleaning plan and confirm each finished task in the app.
- Clean first, then disinfect. Dose products as instructed and store them away from food.
- Report pests or their traces (droppings, gnaw marks, dead insects) to the manager at once.
- Keep waste in closed containers and take it out regularly.

# When something goes wrong
Mistakes happen. What matters is that you report them at once: wrong temperature, expired food, broken glass, foreign objects, suspected allergen contact or a guest's complaint. The manager decides what happens to the food and records it.

# Own checks (HACCP)
We check ourselves: temperatures, labels, cleaning and trainings are recorded in the app. These records show the food inspectors that we work safely. They are kept for at least three years. So only enter what you really checked or did.

# Confirmation
I have been instructed about the reasons I must not work and I will inform the manager at once if any of them applies to me. I have received a copy of the guideline or this leaflet, or I can read it in the app at any time.`;

const ONBOARDING_DE = `Willkommen im Team! Diese Erstunterweisung erfolgt vor deinem ersten Arbeitstag mit Lebensmitteln. Sie enthält die Belehrung über die Tätigkeitshindernisse nach der Leitlinie zur Sicherung der gesundheitlichen Anforderungen an Personen beim Umgang mit Lebensmitteln. In den ersten Wochen folgen die jährliche Hygieneschulung und, wenn du Gäste berätst, die Allergenschulung.

# Wann du nicht arbeiten darfst
Melde dich sofort bei der Leitung und arbeite nicht mit Lebensmitteln, wenn du:
- Durchfall und/oder Erbrechen hast,
- infizierte oder eitrige Wunden oder Hautausschläge an Händen, Armen, Hals oder Kopf hast, die sich nicht sicher abdecken lassen,
- Gelbsucht, ansteckende Tuberkulose oder eine andere über Lebensmittel übertragbare Krankheit hast oder der Verdacht darauf besteht.

Ob du wieder arbeiten darfst, entscheidet ein Arzt.

# Die wichtigsten Regeln ab dem ersten Tag
- Hände waschen, mit Einweghandtuch trocknen und desinfizieren: vor Arbeitsbeginn, nach jeder Pause, nach dem WC, nach rohen Lebensmitteln, nach Abfall und vor jedem neuen Arbeitsschritt.
- Saubere Arbeitskleidung und Kopfbedeckung. Kein Schmuck, keine Uhr, Fingernägel kurz und ohne Lack.
- In der Küche nicht rauchen, essen oder Kaugummi kauen.
- Wunden mit farbigem, wasserfestem Pflaster und Handschuh abdecken.
- Rohes und Verzehrfertiges getrennt halten. Brettfarben: Rot rohes Fleisch, Gelb rohes Geflügel, Blau roher Fisch, Grün Obst und Gemüse, Braun gegartes Fleisch und Wurst, Weiß Brot, Teig und Käse.
- Jedes geöffnete, aufgetaute oder zubereitete Produkt sofort etikettieren. Abgelaufene Ware nicht verwenden.
- Bei Fragen zu Allergenen nie raten, sondern an die zuständige Person verweisen.

# So arbeitest du mit der App
- Du meldest dich mit deinem Namen an. Was du einträgst, wird mit deinem Namen gespeichert.
- Etiketten: Produkt wählen, Zustand wählen (geöffnet, aufgetaut, eingefroren, hergestellt), Etikett drucken und sofort aufkleben.
- Temperaturen: alle Kühlgeräte zur festgelegten Zeit messen und eintragen. Bei einem Wert außerhalb des Bereichs eine Maßnahme wählen und die Leitung informieren.
- Reinigung: erledigte Aufgaben abhaken, nicht im Voraus und nicht für andere.
- Wenn die App nicht funktioniert oder der Drucker streikt: Leitung informieren und auf Papier weiterdokumentieren.

# Ansprechpartner
Bei Fragen, Fehlern oder Unsicherheit wende dich an die Leitung deines Standorts. Fehler sofort zu melden ist richtig und wird nicht bestraft.

# Bestätigung
Ich wurde vor Arbeitsbeginn mündlich und schriftlich über die Tätigkeitshindernisse und die Hygieneregeln belehrt. Ich verpflichte mich, die Leitung sofort zu informieren, wenn eines der genannten Hindernisse bei mir auftritt. Ich habe eine Kopie der Belehrung erhalten oder kann sie jederzeit in der App nachlesen.`;

const ONBOARDING_EN = `Welcome to the team! This initial briefing takes place before your first working day with food. It contains the instruction on the reasons you must not work, under the Austrian guideline on health requirements for people handling food. In your first weeks you will also take the yearly hygiene training and, if you advise guests, the allergen training.

# When you must not work
Report to the manager at once and do not work with food if you:
- have diarrhoea and/or vomiting,
- have infected or festering wounds or rashes on hands, arms, neck or head that cannot be covered safely,
- have jaundice, infectious tuberculosis or another disease that can spread through food, or it is suspected.

A doctor decides when you may work again.

# The key rules from day one
- Wash your hands, dry them with a single-use towel and disinfect: before starting work, after every break, after the toilet, after raw food, after waste and before every new task.
- Clean work clothes and a head covering. No jewellery, no watch, nails short and unpolished.
- Do not smoke, eat or chew gum in the kitchen.
- Cover wounds with a coloured, waterproof plaster and a glove.
- Keep raw and ready-to-eat food apart. Board colours: red raw meat, yellow raw poultry, blue raw fish, green fruit and vegetables, brown cooked meat and cold cuts, white bread, dough and cheese.
- Label every opened, thawed or prepared product straight away. Do not use expired food.
- Never guess about allergens; refer the guest to the person in charge.

# How to use the app
- You sign in with your name. Whatever you enter is saved with your name.
- Labels: choose the product, choose its state (opened, thawed, frozen, made here), print the label and stick it on straight away.
- Temperatures: measure all fridges and freezers at the set time and enter the values. If a value is out of range, choose an action and inform the manager.
- Cleaning: tick off finished tasks, not in advance and not for others.
- If the app does not work or the printer fails: inform the manager and keep records on paper.

# Who to ask
For questions, mistakes or when you are unsure, go to the manager of your site. Reporting a mistake straight away is the right thing to do and will not be punished.

# Confirmation
Before starting work I was instructed orally and in writing about the reasons I must not work and about the hygiene rules. I will inform the manager at once if any of these reasons applies to me. I have received a copy of this instruction or can read it in the app at any time.`;

const ALLERGEN_DE = `Gäste mit Allergien oder Unverträglichkeiten verlassen sich auf unsere Auskunft. Eine falsche Antwort kann schwere Folgen haben, bis hin zum lebensbedrohlichen allergischen Schock. Nach der Allergeninformationsverordnung (AIVO, § 3) dürfen nur geschulte Personen mündlich über Allergene informieren, und die Schulung muss nachgewiesen werden. Diese Schulung erfolgt bei Eintritt und bei Änderungen und wird regelmäßig wiederholt, spätestens nach drei Jahren.

# Allergie und Unverträglichkeit
- Bei einer Lebensmittelallergie reagiert das Immunsystem auf einen eigentlich harmlosen Stoff. Schon kleinste Mengen (Spuren, Brösel, ein Spritzer Sauce) können Beschwerden auslösen: Juckreiz, Schwellungen, Atemnot, Kreislaufversagen.
- Bei einer Unverträglichkeit (z. B. Laktose, oder Zöliakie bei Gluten) sind die Beschwerden meist im Verdauungstrakt. Auch das nehmen wir ernst.

# Die 14 Hauptallergene (VO (EU) 1169/2011, Anhang II)
- A: glutenhaltiges Getreide (Weizen, Roggen, Gerste, Hafer, Dinkel, Kamut)
- B: Krebstiere
- C: Eier
- D: Fisch
- E: Erdnüsse
- F: Soja
- G: Milch und Laktose
- H: Schalenfrüchte (Mandel, Haselnuss, Walnuss, Cashew, Pekannuss, Paranuss, Pistazie, Macadamia)
- L: Sellerie
- M: Senf
- N: Sesam
- O: Schwefeldioxid und Sulfite (ab 10 mg/kg bzw. 10 mg/l)
- P: Lupinen
- R: Weichtiere (Muscheln, Schnecken, Tintenfisch)

Die Buchstaben sind die in Österreich üblichen Allergencodes. Sie stehen in der App bei jedem Produkt.

# So informieren wir Gäste
- Die Allergeninformation muss während der gesamten Öffnungszeit verfügbar sein. Sie beruht auf der schriftlichen Dokumentation (Rezepturen, Produktdatenblätter, Angaben in der App), nie auf dem Gedächtnis.
- Im Lokal hängt ein gut sichtbarer Hinweis, z. B. „Unser Personal informiert Sie gerne über allergene Zutaten“.
- Fragt ein Gast nach Allergenen, schaust du in der Dokumentation nach. Weißt du es nicht sicher, rätst du nicht, sondern holst die zuständige Person.
- Sag nie „da ist nichts drin“, wenn du es nicht geprüft hast. Kannst du einen Kreuzkontakt nicht ausschließen, sag das dem Gast ehrlich.

# Kreuzkontakt vermeiden
- Für Allergiker-Bestellungen Hände waschen, frische Handschuhe, saubere Bretter, Messer, Schöpfer und Bleche verwenden.
- Keine Beläge oder Saucen aus Behältern nehmen, in die andere Zutaten gefallen sind.
- Frittieröl, Kochwasser und Backflächen können Allergene übertragen (z. B. Fisch, Krebstiere, Gluten).
- Allergiker-Bestellung getrennt und gekennzeichnet zum Gast bringen.

# Änderungen
- Neue Lieferanten, andere Produkte oder geänderte Rezepte können neue Allergene bringen. Melde jede Änderung der Leitung, damit die Allergene in der App und auf der Karte aktualisiert werden.
- Die Leitung prüft neue Produktdatenblätter, bevor ein Produkt verwendet wird.

# Bestätigung
Ich kenne die 14 Hauptallergene, weiß, wo die Allergeninformation zu finden ist, und gebe nur Auskunft, die ich in der Dokumentation geprüft habe.`;

const ALLERGEN_EN = `Guests with allergies or intolerances rely on what we tell them. A wrong answer can have serious consequences, up to a life-threatening allergic shock. Under the Austrian allergen information regulation (AIVO, § 3) only trained people may give oral information about allergens, and the training must be documented. This training takes place when you join and when something changes, and is repeated regularly, after three years at the latest.

# Allergy and intolerance
- With a food allergy the immune system reacts to a substance that is normally harmless. Even tiny amounts (traces, crumbs, a splash of sauce) can cause symptoms: itching, swelling, difficulty breathing, circulatory collapse.
- With an intolerance (e.g. lactose, or coeliac disease with gluten) the symptoms are usually in the digestive tract. We take that seriously too.

# The 14 main allergens (Regulation (EU) 1169/2011, Annex II)
- A: cereals containing gluten (wheat, rye, barley, oats, spelt, kamut)
- B: crustaceans
- C: eggs
- D: fish
- E: peanuts
- F: soy
- G: milk and lactose
- H: tree nuts (almond, hazelnut, walnut, cashew, pecan, Brazil nut, pistachio, macadamia)
- L: celery
- M: mustard
- N: sesame
- O: sulphur dioxide and sulphites (from 10 mg/kg or 10 mg/l)
- P: lupin
- R: molluscs (mussels, snails, squid)

The letters are the allergen codes used in Austria. They are shown in the app for every product.

# How we inform guests
- Allergen information must be available during all opening hours. It is based on the written records (recipes, product data sheets, the details in the app), never on memory.
- A clearly visible notice is displayed, e.g. "Our staff will gladly inform you about allergenic ingredients".
- If a guest asks about allergens, look it up in the records. If you are not sure, do not guess; get the person in charge.
- Never say "there is nothing in it" unless you have checked. If you cannot rule out cross-contact, tell the guest honestly.

# Avoiding cross-contact
- For an allergy order wash your hands, use fresh gloves and clean boards, knives, ladles and trays.
- Do not take toppings or sauces from containers that other ingredients have fallen into.
- Frying oil, cooking water and baking surfaces can carry allergens (e.g. fish, crustaceans, gluten).
- Bring an allergy order to the guest separately and marked.

# Changes
- New suppliers, different products or changed recipes can bring new allergens. Report every change to the manager so the allergens in the app and on the menu are updated.
- The manager checks new product data sheets before a product is used.

# Confirmation
I know the 14 main allergens, I know where to find the allergen information, and I only give information that I have checked in the records.`;

module.exports = [
  {
    kind: 'hygiene', title: 'Jährliche Hygieneschulung und Belehrung', validMonths: 12,
    goal: 'Gefahren, Tätigkeitshindernisse, Personal-, Produkt- und Betriebshygiene, Temperaturen, Brettfarben, Reinigung, Eigenkontrolle und Verhalten bei Fehlern kennen und anwenden.',
    text: HYGIENE_DE, textEn: HYGIENE_EN
  },
  {
    kind: 'onboarding', title: 'Erstunterweisung und Belehrung neue Mitarbeiter', validMonths: 0,
    goal: 'Vor Arbeitsbeginn Tätigkeitshindernisse, die wichtigsten Hygieneregeln und die Dokumentation in der App kennen.',
    text: ONBOARDING_DE, textEn: ONBOARDING_EN
  },
  {
    kind: 'allergen', title: 'Allergenschulung (AIVO)', validMonths: 36,
    goal: 'Die 14 Hauptallergene kennen, Gäste anhand der Dokumentation richtig informieren und Kreuzkontakt vermeiden.',
    text: ALLERGEN_DE, textEn: ALLERGEN_EN
  }
];
