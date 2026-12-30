-- Starting content. Only inserts when the projects table is empty.
INSERT INTO projects (title, category, summary, url, tags, specs, featured, sort, image_path)
SELECT * FROM (VALUES
  ('Felduf Pharmacy', 'E-commerce',
   'A full online pharmacy for a shop in Offinso-Boamang. Customers browse medicines and medical equipment by category, pay with mobile money or card, send prescriptions and track their delivery, all from their phone.',
   'https://felduf-pharmacy.vercel.app', ARRAY['Next.js','React','Paystack'],
   '[{"label":"Payments","value":"Mobile money, card and cash on delivery"},{"label":"Features","value":"Prescriptions, quotes and order tracking"},{"label":"Built with","value":"Next.js · React · Paystack"}]'::jsonb,
   true, 1, '/assets/felduf-v2.jpg'),
  ('FelAnn Real Estate', 'Real Estate',
   'A website for homes to buy and rent across Ghana. Visitors tap a region on the map, browse homes priced in cedis and dollars, look inside, and book a viewing or list a home to sell. It also installs as an app.',
   'https://felann-realestate.vercel.app', ARRAY['Astro','Interactive map','Web app'], '[]'::jsonb, false, 2, '/assets/felann-v2.jpg'),
  ('Gift Aesthetics Importation', 'E-commerce',
   'An online shop for an importer of home, beauty, fashion and tech goods. Shoppers buy what is already in stock or pre-order items to be brought in, then track their order.',
   'https://gift-aesthetics-importation.vercel.app', ARRAY['Online shop','Pre-orders','Order tracking'], '[]'::jsonb, false, 3, '/assets/gift-v2.jpg'),
  ('AJ Iron Gym', 'Fitness',
   'A website for a strength gym. Visitors load plates onto a bar to compare memberships, where each plate is the months on the plan, explore strength, cardio and coaching programs, and book a class.',
   'https://gymproject-nine.vercel.app', ARRAY['Memberships','Class booking','Interactive'], '[]'::jsonb, false, 4, '/assets/gym-v2.jpg'),
  ('Wear Jesu', 'Fashion Store',
   'An online store for a faith-inspired clothing brand made in Ghana. Shoppers pay with mobile money and confirm orders on WhatsApp.',
   'https://wearjesu.vercel.app', ARRAY['Next.js','E-commerce','Mobile money'], '[]'::jsonb, false, 10, '/assets/wearjesu-v2.jpg'),
  ('Rhema Foundation', 'Non-profit',
   'A website for a Kumasi non-profit running school support, health outreach, food drives and skills training. Visitors can explore programmes, read field stories and donate by mobile money or card.',
   'https://outreachrhemafoundation.vercel.app', ARRAY['Donations','Paystack','Non-profit'], '[]'::jsonb, false, 11, '/assets/rhema-v2.jpg'),
  ('Stormrex Eatery', 'Restaurant',
   'A website for a Ghanaian eatery in Adenta. Guests see what is cooking each day, order jollof, banku or fufu for pickup or delivery, and reserve a table. Staff run orders, bookings and the menu from their own dashboard.',
   'https://stormrex-eatery.vercel.app', ARRAY['Next.js','Online orders','Bookings'], '[]'::jsonb, false, 5, '/assets/stormrex-v2.jpg'),
  ('Didi Good Essentials', 'E-commerce',
   'An online shop for a maker of soaps, bleach, disinfectants and cleaning tools. Shoppers browse by what they are cleaning, catch seasonal deals and fill a basket in Ghana cedis.',
   'https://didigoodessentials.vercel.app', ARRAY['Online shop','Basket','Offers'], '[]'::jsonb, false, 6, '/assets/didigood-v2.jpg'),
  ('Eniola Dental Care', 'Healthcare',
   'A website for a dental group with clinics across Ghana. Patients explore treatments from check-ups to braces and implants, find the nearest clinic and book an appointment. It also installs as an app.',
   'https://dentalproject-rho.vercel.app', ARRAY['Appointments','Clinic finder','Web app'], '[]'::jsonb, false, 7, '/assets/eniola-v2.jpg'),
  ('VicAnn Grill & Burgers', 'Restaurant',
   'A bold website for a burger grill in Adoato, open daily from 11am. Visitors flip through the menu, combos and gallery, read the story and find their way there. It also installs as an app.',
   'https://vicann-grill-burgers.vercel.app', ARRAY['Menu','Combos','Web app'], '[]'::jsonb, false, 8, '/assets/vicanngrill-v2.jpg'),
  ('VicAnn Cafe', 'Restaurant',
   'A website for a coffee, bakery and breakfast spot. Guests build their own drink, add pastries to a cart, see the offers and book a table.',
   'https://coffeecafe-plum.vercel.app', ARRAY['Menu','Cart','Table booking'], '[]'::jsonb, false, 9, '/assets/vicanncafe-v2.jpg'),
  ('Brynegear', 'Concept',
   'A demo store for gaming and work mice, built to show what a product page can do. Visitors change the lighting, add weights, remap buttons and feel the difference DPI makes before they buy.',
   'https://mouseproject.vercel.app', ARRAY['Demo store','Product builder','Interactive'], '[]'::jsonb, false, 12, '/assets/brynegear-v2.jpg'),
  ('IronHorn Scripture', 'Concept',
   'An illustrated archive of a fictional world, the Iron Wastes. Readers move through its machines, relics and factions in a design inspired by old printed field guides.',
   'https://ironscriptureproject.vercel.app', ARRAY['Storytelling','Illustration','Archive'], '[]'::jsonb, false, 13, '/assets/ironscripture-v2.jpg')
) AS v(title, category, summary, url, tags, specs, featured, sort, image_path)
WHERE NOT EXISTS (SELECT 1 FROM projects);

INSERT INTO team_members (name, role, bio, sort)
SELECT 'Felix', 'Founder & Lead Developer', 'Designs and builds every CodeNoJutsu project, from first sketch to launch.', 1
WHERE NOT EXISTS (SELECT 1 FROM team_members);
