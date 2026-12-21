-- Starting content. Only inserts when the projects table is empty.
INSERT INTO projects (title, category, summary, url, tags, specs, featured, sort, image_path)
SELECT * FROM (VALUES
  ('Felduf Pharmacy', 'E-commerce',
   'A full online pharmacy for a shop in Offinso-Boamang. Customers browse medicines and medical equipment by category, pay with mobile money or card, send prescriptions and track their delivery, all from their phone.',
   'https://felduf-pharmacy.vercel.app', ARRAY['Next.js','React','Paystack'],
   '[{"label":"Payments","value":"Mobile money, card and cash on delivery"},{"label":"Features","value":"Prescriptions, quotes and order tracking"},{"label":"Built with","value":"Next.js · React · Paystack"}]'::jsonb,
   true, 1, '/assets/felduf.jpg'),
  ('Wear Jesu', 'Fashion Store',
   'An online store for a faith-inspired clothing brand made in Ghana. Shoppers pay with mobile money and confirm orders on WhatsApp.',
   'https://wearjesu.netlify.app', ARRAY['Next.js','E-commerce','Mobile money'], '[]'::jsonb, false, 2, '/assets/wearjesu.jpg'),
  ('Rhema Foundation', 'Non-profit',
   'A website for a Kumasi non-profit running school support, health outreach, food drives and skills training. Visitors can explore programmes, read field stories and donate by mobile money or card.',
   'https://outreachrhemafoundation.vercel.app', ARRAY['Donations','Paystack','Non-profit'], '[]'::jsonb, false, 3, '/assets/rhema.jpg')
) AS v(title, category, summary, url, tags, specs, featured, sort, image_path)
WHERE NOT EXISTS (SELECT 1 FROM projects);

INSERT INTO team_members (name, role, bio, sort)
SELECT 'Felix', 'Founder & Lead Developer', 'Designs and builds every CodeNoJutsu project, from first sketch to launch.', 1
WHERE NOT EXISTS (SELECT 1 FROM team_members);
