import type { HubVideo } from '../lib/hubVideos'

// ─────────────────────────────────────────────────────────────────────────────
// DEMO CONTENT for the Videos Hub — real videos from RMIT University's own YouTube
// channel (@rmit), plus the GCMC 2025/2026 showreel (unlisted), so the page can be seen
// working before the team's videos are linked on tasks. Titles, publish dates and the
// first line of each description are RMIT's own (from the channel's public feeds; dates
// marked "approximate" weren't in a feed). All were checked to allow embedding.
// The CATEGORIES, campaigns, squads and FA folders are DEMO ONLY — made up to show the
// page's features (incl. videos sharing one FA folder). Nothing here is stored anywhere;
// switch it off with SHOW_DEMO_VIDEOS (lib/hubVideos).
// ─────────────────────────────────────────────────────────────────────────────

const SP = 'https://rmit.sharepoint.com/sites/GCMC-Video/Shared%20Documents'
const FOLDER = {
  arrival: `${SP}/International/Pre-arrival%20series/Masters`,
  study: `${SP}/Study%20at%20RMIT/Recruitment%20films`,
  research: `${SP}/Research/Research%20stories`,
  postcarbon: `${SP}/Research/Post-Carbon%20Research%20Centre`,
  lewitt: `${SP}/Design/Sol%20LeWitt%20series`,
  ngv: `${SP}/Partnerships/NGV`,
  talks: `${SP}/Events/Provocations`,
  wildhope: `${SP}/Events/Wild%20Hope`,
  impact: `${SP}/Social%20impact/Stories`,
  brand: `${SP}/Brand%20films/Masters`,
}

type Seed = [videoId: string, title: string, category: string, campaign: string, squad: string, date: string, fa: string, description: string, people?: string[]]

const SEEDS: Seed[] = [
  // Brand & culture — the GCMC showreel (UNLISTED on YouTube: checks the hub plays unlisted links)
  ['3geq56mm-hc', 'GCMC Showreel 2025/2026', 'Brand & culture', 'Always On', 'DOM', '2026-12-03', FOLDER.brand, 'RMIT Global Content and Marketing showreel for 2025/2026 — the year’s work in one cut. Unlisted on YouTube.', ['Eden', 'Tran', 'Truc', 'Tuyet']],
// Student life
  ['m1NChXr9jSM', 'Live in Melbourne and settling in', 'Student life', 'Pre-arrival', 'INTON', '2026-11-19', FOLDER.arrival, 'Find a place that feels like home, from student accommodation close to campus to a Melbourne share house.'],
  ['OAKU6VhzBjA', 'Get started at RMIT: Enrolment and unlock your services', 'Student life', 'Pre-arrival', 'INTON', '2026-11-16', FOLDER.arrival, 'We’ll walk you through enrolling in your classes and accessing RMIT student services before you arrive.'],
  ['SqoRbY3hI7U', 'Your RMIT community: Make friends and join in', 'Student life', 'Pre-arrival', 'INTON', '2026-11-16', FOLDER.arrival, 'Make friends as you settle into life at RMIT by joining a student club, exploring cultural societies or trying a new sport.'],
  ['P75L9sf1rac', 'Wellbeing and support: We\'re here for you', 'Student life', 'Pre-arrival', 'INTON', '2026-11-16', FOLDER.arrival, 'Moving to a new country can feel overwhelming, so get to know the peer mentors, wellbeing resources and counselling services here to support you.'],
  ['wdnGxYBxogY', 'Your health is supported - OSHC made simple', 'Student life', 'Pre-arrival', 'INTON', '2026-11-16', FOLDER.arrival, 'Wondering what to do if you get sick in Australia? Learn how Overseas Student Health Cover (OSHC) works and where to go for care.'],
  ['GUh2BHM43os', 'Melbourne life and your RMIT campus', 'Student life', 'Pre-arrival', 'INTON', '2026-11-16', FOLDER.arrival, 'Get to know your RMIT campus, find out how to get around Melbourne and discover some favourite local spots.'],
  ['ZtPSTWGkWhI', 'Airport arrival and getting to your accommodation', 'Student life', 'Pre-arrival', 'INTON', '2026-11-16', FOLDER.arrival, 'Flying into Melbourne? Here’s what to expect when you land and how to get from the airport to your accommodation.'],
  ['rEijn8qw2eI', 'Your safety at RMIT and in Melbourne', 'Student life', 'Pre-arrival', 'INTON', '2026-11-16', FOLDER.arrival, 'Feel more confident getting around Melbourne with everyday safety tips and a guide to RMIT’s 24/7 Campus Security.'],
  // Study at RMIT
  ['EqE9fNmFoC8', 'Find path to your future with RMIT Pathways', 'Study at RMIT', 'Always On', 'Student Recruitment', '2026-09-30', FOLDER.study, ''], // date approximate
  ['TtBf4U7Y5fg', 'Discover Design at RMIT with Trishla', 'Study at RMIT', 'Always On', 'Student Recruitment', '2026-08-12', FOLDER.study, ''], // date approximate
  ['9dj6r4paeIs', 'How postgraduate study turned Liz\'s creativity into a design career', 'Study at RMIT', 'Always On', 'Student Recruitment', '2026-08-05', '', ''], // date approximate
  ['znyYWojvahA', 'Shape the Future: Study the Bachelor of Sustainability and Environment', 'Study at RMIT', 'Always On', 'Student Recruitment', '2025-06-05', FOLDER.study, 'Explore biodiversity, climate action, and sustainable policy to help drive solutions for our planet\'s most urgent environmental and social challenges.'],
  // Research
  ['VzKHhF_cJc8', 'Research that makes a difference', 'Research', 'Research', 'DOM', '2026-10-18', FOLDER.research, 'RMIT builds partnerships to create positive impact in the world. We form multi-disciplinary teams with government, community, industry and researchers to deliver innovative solutions. Whether you\'re a small business or interested in collabo'],
  ['w5YIoafsqkA', 'First-ever Aussie study of “forever chemicals” in rain finds safe concentrations for drinking water', 'Research', 'Research', 'DOM', '2026-09-24', FOLDER.research, ''], // date approximate
  ['OdfCI8GgcqY', 'Floating Wetlands improving the health of farm dams', 'Research', 'Research', 'DOM', '2026-07-29', FOLDER.research, ''], // date approximate
  ['cMAFSyxXZ-g', 'Robotic bird helps uncover the mysteries of flight turbulence', 'Research', 'Research', 'DOM', '2026-07-22', '', ''], // date approximate
  ['JfcArlXukck', 'Student Apps Address Mental Health Needs', 'Research', 'Research', 'DOM', '2025-10-30', FOLDER.research, 'Over two days, students from across RMIT\'s STEM College worked in teams, guided by industry partners Northern Health, Bilue and mentors from RMIT, to design app prototypes, using the Apple iOS ecosystem and Xcode, which could help people ma'],
  ['3WjUxzThjjE', 'Australia\'s Cyber Security Gender Gap', 'Research', 'Research', 'DOM', '2026-08-18', '', ''], // date approximate
  ['pOutRu7nqvI', 'RMIT Post-Carbon Research Centre', 'Research', 'Post-Carbon', 'DOM', '2025-11-20', FOLDER.postcarbon, ''], // date approximate
  ['1koacB7my2Y', 'Retrofitting urban precincts: creating liveable post-carbon communities', 'Research', 'Post-Carbon', 'DOM', '2025-10-14', FOLDER.postcarbon, ''], // date approximate
  // Design & art
  ['ZXm8xPjPFSE', 'Deep Timetable: A Nyungar Rail History', 'Design & art', 'BAU', 'DOM', '2026-11-17', '', 'Led by Nyungar Elders this video shows the relationship between Nyungar yarning and the development of rail infrastructure across Nyungar Country.'],
  ['yUrk3t6Syok', 'How to Draw a Not-Straight Line Erica DiBenedetto on Sol LeWitt', 'Design & art', 'BAU', 'DOM', '2026-10-07', FOLDER.lewitt, ''], // date approximate
  ['HIelOn7RUEA', 'Making Good: Redesigning the Everyday', 'Design & art', 'NGV partnership', 'DOM', '2026-08-21', FOLDER.ngv, 'Look back on Making Good: Redesigning the Everyday at the National Gallery of Victoria (NGV): an exhibition exploring how contemporary design is reshaping everyday products and systems into solutions that are better for people and the plane'],
  ['PlQZw8d7GNU', 'Plant Life: The Nature of Design – Semester Studio', 'Design & art', 'NGV partnership', 'DOM', '2026-07-15', FOLDER.ngv, ''], // date approximate
  ['ibQpg_64htA', 'Welcome to the Symbiocene', 'Design & art', 'NGV partnership', 'DOM', '2026-06-30', FOLDER.ngv, ''], // date approximate
  ['2_Ou4pfeCeo', 'Designed by Nature: Creative Lab', 'Design & art', 'Regenerative Futures', 'DOM', '2026-01-13', '', 'In August 2025, the ‘Designed by Nature: Creative Lab’ residency program, presented in partnership by Design Fringe, Royal Botanic Gardens Victoria, and RMIT University, took place at the Royal Botanic Gardens Melbourne. Working onsite at t'],
  ['NmUMuP8XaFo', 'VENTUROUS Design Practice Research Futures in Architecture & Urban Design', 'Design & art', 'BAU', 'DOM', '2026-09-10', '', ''], // date approximate
  // Talks & events
  ['UuXLQjZeGXQ', 'Provocations: Is It Too Late to Save the Internet?', 'Talks & events', 'Public talks', 'DOM', '2026-05-26', FOLDER.talks, 'This lively debate at The Capitol - RMIT tackled the pros and cons of the internet and what can be done to save it from irreversible enshittification.'],
  ['1k8EIEUA8CA', 'Provocations: What will we eat in the future?', 'Talks & events', 'Public talks', 'DOM', '2026-04-14', FOLDER.talks, 'As climate change, population growth, and ecological collapse reshape how we produce and consume food, we need to think outside the (lunch) box to find solutions.'],
  ['2uvX5H7rENM', 'Provocations: Why are we still talking about gender equality?', 'Talks & events', 'Public talks', 'DOM', '2026-03-19', FOLDER.talks, 'The RMIT College of Design and Social Context marked International Women\'s Day 2026 and its theme \'Balancing the Scales\', with a powerful panel of gender equity advocates asking: Why are we still talking about gender equality?'],
  ['h9ThqW0j1iw', 'The Big Anxiety 2022: Honor Eastly - No Feeling is Final', 'Talks & events', 'Public talks', 'DOM', '2026-04-02', '', 'RMIT University awarded the inaugural Capitol Innovation Fund commission of a site-specific work for the Capitol to Honor Eastly\'s - ‘No Feeling is Final’ as part of The Big Anxiety in 2022. The commission was supported by a six-month devel'],
  ['XXFdvH81zLI', 'Wild Hope: Indy Johar Keynote', 'Talks & events', 'Regenerative Futures', 'DOM', '2026-03-19', FOLDER.wildhope, '“What does change look like as we start to think about the future?”'],
  ['dNw0aPCgMFs', 'Wild Hope: To Follow The Old Ways', 'Talks & events', 'Regenerative Futures', 'DOM', '2026-04-02', FOLDER.wildhope, 'Hear from artist, Dr Vicki Couzens (Keerray Woorroong Gunditjmara), and members of the Southern Ocean Protection Embassy Collective (SOPEC) to learn about the fight to protect sacred Sea Country.'],
  ['Ban0_UTXBho', 'Tim Flannery: I Have Seen the Future', 'Talks & events', 'Regenerative Futures', 'DOM', '2026-02-25', '', 'In this wide-ranging discussion, Tim Flannery, award-winning scientist, former Australian of the Year, and Professor of Practice, RMIT University College of Design and Social Context, working with the Planetary Civics Inquiry, explores how '],
  ['hdWabxvthFg', 'Nature Writing Prize: Tim Winton Keynote', 'Talks & events', 'Public talks', 'DOM', '2026-02-25', '', 'RMIT University was thrilled to partner with The Nature Conservancy Australia to celebrate the 2023 Nature Writing Prize, which included a powerful call to arms from author, environment advocate and passionate conservationist, Tim Winton. C'],
  ['-dE9ldCNgNQ', 'Regenerative Futures Institute Launch Event', 'Talks & events', 'Regenerative Futures', 'DOM', '2025-09-18', '', ''], // date approximate
  ['gdEeiJNQXfI', 'Melbourne Music Week 2021 – Simona Castricum Performance: Panic/Desire', 'Talks & events', 'Public talks', 'DOM', '2026-03-19', '', 'Highlights from Panic/Desire by synthwave and technopop artist and architect Simona Castricum, presented in partnership by RMIT University as part of Melbourne Music Week 2021.'],
  // Community & impact
  ['1RRL9QjT6og', 'YUMI – The Whole World: The Pacific fight for climate justice', 'Community & impact', 'Social impact', 'DOM', '2026-10-12', '', 'RMIT University\'s Pacific Initiative, with the Pacific Human Rights Film Festival, presented an evening of conversation and film about climate justice, featuring a special screening of YUMI – The Whole World, the powerful documentary about '],
  ['bJQsqPWlBzs', 'Empowering Youth: The Black Rhinos Project', 'Community & impact', 'Social impact', 'DOM', '2025-05-15', FOLDER.impact, 'Meet The Black Rhinos — a groundbreaking initiative empowering young African Australians through creative storytelling, leadership, and community connection. Led by RMIT\'s Social Equity Research Centre, this project celebrates strength, res'],
  ['8MK-6adBQv8', 'Bridge of Hope Innocence Initiative - 10 Year Anniversary', 'Community & impact', 'Social impact', 'DOM', '2024-12-12', FOLDER.impact, 'The Bridge of Hope Innocence Initiative is a joint venture between RMIT University and The Bridge of Hope Foundation that aims to investigate claims of wrongful conviction. It has been operating for 10 years.'],
  ['RdamkC7L5aY', 'Beyond the Stone Walls Advisory Collective: Voices for Justice', 'Community & impact', 'Social impact', 'DOM', '2025-08-21', FOLDER.impact, ''], // date approximate
  ['ycIaCAbWvQ0', 'Digital Accessibility: Beyond Ticking Boxes', 'Community & impact', 'BAU', 'DOM', '2026-08-26', '', ''], // date approximate
  ['f_Ga8S1WgTM', 'Workplace Adjustments: Removing Barriers So Staff Can Thrive at Work', 'Community & impact', 'BAU', 'DOM', '2026-08-27', '', ''], // date approximate
  // Brand & culture
  ['HZDRR5sXzZU', 'Your future', 'Brand & culture', 'Always On', 'DOM', '2026-11-16', FOLDER.brand, 'Start exploring your career while you study, with hands-on industry experience and support from RMIT Career Connect.'],
  ['5LJesxB87Lw', 'College of Design and Social Context - Sizzle Reel', 'Brand & culture', 'Always On', 'DOM', '2026-10-09', FOLDER.brand, ''], // date approximate
  ['APkiKWaRqdE', 'Celebrating 10+ Years of the ACMI + RMIT Partnership', 'Brand & culture', 'ACMI partnership', 'DOM', '2026-08-14', '', ''], // date approximate
]

export const DEMO_CATEGORIES = ['Student life', 'Study at RMIT', 'Research', 'Design & art', 'Talks & events', 'Community & impact', 'Brand & culture']

export const DEMO_VIDEOS: HubVideo[] = SEEDS.map(([videoId, title, category, campaign, squad, date, faUrl, description, people = []], i) => ({
  key: `demo-${i}`,
  videoId,
  title,
  category,
  campaign,
  squad,
  date,
  faUrl,
  people,
  description: description || undefined,
  taskName: title.split(' — ')[0],
  demo: true,
}))
