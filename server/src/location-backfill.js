'use strict';
// One-off location backfill (Dec 19, 2026): DOVECHEK News updates filed under
// desk cities (Toronto/London/Kano...) before the report form offered every
// country. Each entry is the story's true country/city taken from its own
// headline and description. Applied ONLY to reports authored by
// @dovecheknews, only where the filed location differs — safe to run twice.
// Ambiguous stories (open-sea strikes, multi-country briefs) are deliberately
// NOT listed and keep their filed location.
const LOCATION_BACKFILL = [
  { id: "e0302e6d-c398-455d-8407-bf0d1969b07a", country: "Pakistan", city: "Pasni" }, // 10 civilians and soldier killed in Pasni attack, army says
  { id: "45decd0d-bbf0-4153-a96b-ad94006842a3", country: "Nigeria", city: "Kaura Namoda" }, // 12 abducted people rescued in Zamfara, military says
  { id: "6feac5a7-b954-43fd-8bbb-82b5bccd50a9", country: "Kenya", city: "Salama" }, // 12 killed in Kenya highway crash, police say
  { id: "ea080e94-3d23-4052-80f0-d898271b83e3", country: "Djibouti", city: "" }, // 19 rescued off Djibouti, search continues, officials say
  { id: "50ea92b4-61b6-4eec-93bf-5e03180963df", country: "Sri Lanka", city: "" }, // 23 crew rescued from fire-hit tanker south of Sri Lanka
  { id: "d109eb11-bcb9-4dd3-be86-d32fa4e3ac97", country: "France", city: "" }, // 370 arrested in France protests, ministry says
  { id: "88ec4006-6846-4823-b3d6-2a6d90dcefef", country: "Colombia", city: "Inza" }, // 52 injured in explosion at festival in Inza, Colombia, mayor says
  { id: "9abeea1c-f003-46f2-8eac-5cb24b9720da", country: "Israel", city: "Jerusalem" }, // 53 rescued from Jerusalem tower fire, fire service says
  { id: "740e8641-01a0-4361-b019-37a5d4e6a9dc", country: "Bangladesh", city: "Teknaf" }, // 67 people rescued in Teknaf, Bangladesh, officials say
  { id: "e7877d71-1307-44b8-bcb5-1dfca8100b37", country: "Ecuador", city: "San Vicente" }, // At least 11 dead, 12 missing in Ecuador floods, officials say
  { id: "139f8bc5-4818-43f2-ac5a-ad1ceccbcfcc", country: "Colombia", city: "Padilla" }, // At least 13 killed in southwest Colombia attack, president says
  { id: "b496a18f-9438-4d3f-a978-26e84b4c33c8", country: "Italy", city: "Lampedusa" }, // At least 14 dead, 32 rescued off Lampedusa, officials say
  { id: "10744cb1-e22e-4dd3-aa2a-31a10533ba6d", country: "Sudan", city: "Nyala" }, // At least 160 killed in Darfur camp strikes, officials say
  { id: "0e24dcff-6e96-425f-b544-6b54798f4e82", country: "China", city: "Huining" }, // At least 39 killed in northwest China quake, state media say
  { id: "ce56235e-6857-44c6-8788-b5acd51e6de7", country: "Canada", city: "" }, // Canada boosts airport baggage security at nine airports
  { id: "1c512967-b4b3-464b-baf3-ee76829f46c7", country: "US", city: "Channelview" }, // Channelview plant fire out, no workers hurt, company says
  { id: "6dec181e-050f-4bdf-93df-7573b912606a", country: "Nigeria", city: "" }, // Eight kidnapped people rescued in Sokoto and Zamfara, army says
  { id: "d6de3bf7-c4d7-4dc6-8d79-a5fd7de27f39", country: "UK", city: "Enniskillen" }, // Enniskillen sorting office evacuated in security alert, police say
  { id: "c7e6efed-b9f7-4be8-9a9d-7652c027ab7d", country: "US", city: "Miami" }, // Ex-Bahamian police chief arrested in Miami, ambassador says
  { id: "52cb9615-ee56-4182-a2ca-0baff4a1f494", country: "DR Congo", city: "Plaine Savo" }, // Fighting hits MSF health post in DR Congo camp, MSF says
  { id: "01ecdfba-c8b0-44cb-806c-f91e806dcd5d", country: "Nigeria", city: "Agbara" }, // Five-year-old twins rescued in Lagos, police say
  { id: "3d8cdc46-1988-4e01-af3e-cbdb9b0d7fe8", country: "Ukraine", city: "Kharkiv" }, // Four killed in Kharkiv strikes, officials say
  { id: "7d4a63e3-a332-4fc1-b86e-26f750e1bb8f", country: "Philippines", city: "Pasay City" }, // Four killed, including police officer, in Pasay City shooting, police say
  { id: "5deb123d-baf4-4af6-84ea-1f290d6bb93e", country: "Nigeria", city: "Sekona" }, // Four rescued, three dead in Osun road attacks, police say
  { id: "ae4d10cf-4f02-42c5-b932-c8a4f11d8d2b", country: "Nigeria", city: "Kaduna" }, // Four suspected terrorists killed in Kaduna and Zamfara, military says
  { id: "62b2add0-4daa-4512-93db-8d92964b7975", country: "Canada", city: "Guelph" }, // Guelph police warn of police-impersonation crypto scams
  { id: "28fd415a-af88-495c-800e-e6eb85247e27", country: "South Sudan", city: "Greater Pibor" }, // Heavy clashes in South Sudan's Greater Pibor displace thousands, officials say
  { id: "36685678-2bf9-4722-949a-31f328055dc4", country: "India", city: "Asansol" }, // India coal mine death toll rises to 50, officials say
  { id: "59662cdf-fec5-48da-8c59-061fe46ab280", country: "Nigeria", city: "Kirfi" }, // Kidnap victim rescued in Bauchi, police say
  { id: "51debd4b-29a9-4373-b1bb-5fa8be8e9ebf", country: "Nigeria", city: "Kaduna" }, // Kidnap victim rescued in Kaduna, military says
  { id: "43f1c3ba-2b8b-47a9-8268-11617f129185", country: "Nigeria", city: "Anambra" }, // Man rescued as police foil abduction in Anambra, police say
  { id: "b176d73b-e706-4e0d-b8e0-e66b59c81eeb", country: "Canada", city: "Saint-Hyacinthe" }, // Missing US plane found empty at Quebec airfield, police say
  { id: "15cc47bf-d63f-47b8-b172-a33416bec417", country: "DR Congo", city: "Masisi" }, // More than 130 civilians reportedly killed in Masisi, UN says
  { id: "76d29feb-102d-494a-bfc0-b616e8d08052", country: "Mozambique", city: "Namuno" }, // Mozambique bar calls for probe as Namuno toll disputed
  { id: "62f9d99a-21ef-467b-b7d4-7d0692fe8bc9", country: "Nigeria", city: "" }, // Nine suspects arrested in Katsina and Kebbi, military says
  { id: "0ef617f8-e41f-4358-a608-31ee4e891fb4", country: "North Korea", city: "Jongju" }, // North Korea fires projectiles toward Yellow Sea, South Korea says
  { id: "0a6e2b45-f224-4b72-845c-d322456d5d4d", country: "France", city: "Paris" }, // Officer and passerby wounded in Paris shooting, police say
  { id: "93058290-2452-4f41-a260-082f3874fb35", country: "Ukraine", city: "Zaporizhzhia" }, // One killed, 23 injured in overnight Zaporizhzhia strikes, officials say
  { id: "8d69ba89-efbd-42b4-bcb4-7a2181f8063e", country: "Nigeria", city: "Sekona" }, // Osun abductors demand ransom as police send reinforcements, police say
  { id: "182b6aba-ee76-43c7-a657-c9dcc220ba26", country: "Canada", city: "" }, // Peel police recover 40 stolen vehicles worth over $1.7 million, police say
  { id: "5b62604c-0541-42d6-a323-e004921e25fc", country: "Peru", city: "Huancavelica" }, // Peru landslide death toll rises to 21, officials say
  { id: "dc3ee963-ff00-4105-87e9-ce8c1609e083", country: "Peru", city: "Huancavelica" }, // Peru landslide kills at least 13, four missing, officials say
  { id: "1d9ff2f4-7114-499f-8e96-0097968ed47d", country: "Nigeria", city: "Owerri" }, // Police say 58 babies rescued in Owerri, Nigeria
  { id: "a3260e8d-9b96-4a1e-acf0-16fca1165f96", country: "Canada", city: "" }, // Quebec police arrest 69 in organized-crime raids, police say
  { id: "07bd143c-ec4a-4f53-99ac-0923e624bcba", country: "Nigeria", city: "Sekona" }, // Rescue ordered after Osun bus attack, governor says
  { id: "cde4b4e8-c6c7-4146-823e-803cf3fdb522", country: "India", city: "Asansol" }, // Rescuers battle gas to reach trapped India miners
  { id: "cd4fd772-d5ba-4e54-be48-367c02d5e97b", country: "Serbia", city: "Baric" }, // Serbia plant blast toll rises to 14, officials say
  { id: "b9a81918-09c9-43b8-b955-4a761e53d87e", country: "Ukraine", city: "Kyiv" }, // Seven killed in Kyiv missile attack, mayor says
  { id: "b25d5694-f575-4db9-b908-e384f68c79d9", country: "Nigeria", city: "Kaduna" }, // Six kidnapped people rescued in Kaduna forest, army says
  { id: "a20d8f11-7041-4d72-9ce8-47b5691b5950", country: "Colombia", city: "\u00c1brego" }, // Six soldiers killed in Colombia drone attacks, army says
  { id: "9598c2f2-3eb2-4962-aed2-26cdeb3b4213", country: "Canada", city: "Chilliwack" }, // Suspicious Chilliwack fire displaces three families, officials say
  { id: "11422447-6549-457b-ba9e-042765fa1068", country: "Haiti", city: "Carrefour" }, // Thousands evacuated by boat from Carrefour, Haiti
  { id: "3e5521d1-448f-4b47-8e74-1e539fd0d4d3", country: "UK", city: "Londonderry" }, // Three die in Londonderry house fire, police say
  { id: "93c77a95-5b12-42dc-8a3f-79df6a371b19", country: "Canada", city: "New Westminster" }, // Three hurt in assault near New Westminster school, police say
  { id: "827d603c-ef2b-4011-a7af-b23dcc5f4652", country: "Romania", city: "Sulina" }, // Three ships struck by drones off Romania, officials say
  { id: "5874a237-ef0d-46f6-86a7-99091dabb170", country: "US", city: "Portsmouth Township" }, // Two Michigan deputies critically wounded on welfare check, police say
  { id: "d43bdc4c-104b-4348-874d-ca38cda387c2", country: "Pakistan", city: "Shangla" }, // Two constables killed in Shangla, Pakistan, police say
  { id: "47814fcd-5fbf-4cd8-92d9-47198cb7509d", country: "Germany", city: "Hagenow" }, // Two dead, 27 injured in Germany coach crash, police say
  { id: "c512092d-994f-4742-a44d-35233083fc09", country: "Ukraine", city: "Kharkiv" }, // Two injured in overnight drone attack on Kharkiv, officials say
  { id: "3a1968e4-01e7-4de6-b32c-99745e220c36", country: "South Africa", city: "Randfontein" }, // Two kidnapped men rescued unharmed in Randfontein, police say
  { id: "38a073ab-2134-469d-9517-983c892101db", country: "Syria", city: "" }, // Two killed as Israeli shell hits UN facility in Syria, officials say
  { id: "ded3f4b1-2048-416d-96bc-78a8e7b39983", country: "Pakistan", city: "Khairpur" }, // Two killed in Khairpur police station blast, officials say
  { id: "04110ec9-1e76-4bf1-97e1-cb7bb1d858e6", country: "Nigeria", city: "Ndokwa West" }, // Two killed in renewed Delta community clash, police say
  { id: "5e6f1fab-8108-4011-ab73-db7c1dea1e00", country: "Pakistan", city: "Bajaur" }, // Two polio health workers killed in Bajaur, authorities say
  { id: "3de0f112-5fbe-4f2a-a8a5-16ec1301a7e7", country: "Oman", city: "Khasab" }, // Two sailors missing after dhow incident off Oman, India says
  { id: "8c723d5d-2829-4956-b64d-238f9fed241a", country: "Haiti", city: "Carrefour" }, // UN records 297 killed in Haiti operation
  { id: "0d718631-e127-45d2-9a0b-6c36640cd551", country: "Belarus", city: "Homel" }, // Ukraine and Russia exchange 500 prisoners each, both sides say
];
module.exports = { LOCATION_BACKFILL };
