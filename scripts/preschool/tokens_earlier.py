"""Sample text in the 19 earlier pre-school templates, mapped to content keys. The same sample text appears in every
template's shared sections; the header and hero text is read from each template by convert.py."""

T = {
  "School code 000000 · UDISE 0000000 · Your City": "subline", "School code 000000 · Your City": "subline",
  "Your City · School code 000000": "subline", "Your City": "city",
  "Admissions open for the new session": "ticker.0", "Free campus tour every Saturday": "ticker.1",
  "Limited seats in Playgroup": "ticker.2", "Sample announcements, edit from the site editor": "ticker.3",
  "Play-based": "why.2.title", "2027": "admYear", "12 Garden Road, Your City": "contact.address", "Est. sample year · Your City": "subline",
  # quick links
  "Campus tour": None, "Book a visit": None, "Admission": None, "How to apply": None, "School calendar": None,
  "Dates and events": None, "Fee details": None, "Plans and fees": None,
  # about
  "10+": "about.badge", "About our school": None, "A warm first school for your little one": "about.title",
  "Small groups with a 1:8 teacher ratio": "about.points.0", "Play-based, activity-led learning": "about.points.1",
  "Safe, clean and cheerful campus": "about.points.2", "How admission works": None,
  # stats
  "1:8": "stats.0.value", "teacher ratio": "stats.0.label", "4": "stats.1.value", "age programmes": "stats.1.label",
  "3 hrs": "stats.2.value", "gentle school day": "stats.2.label", "100%": "stats.3.value", "play-based": "stats.3.label",
  # programmes
  "The right class for every age": "programmes.title",
  "Four small-group programmes designed around how young children really learn.": "programmes.lead",
  "1.5 – 2 yrs": "programmes.0.ages", "Playgroup": "programmes.0.name", "Songs, sensory trays and short cosy sessions with a parent nearby.": "programmes.0.text",
  "2 – 2.5 yrs": "programmes.1.ages", "Toddlers": "programmes.1.name", "Water play, blocks and first friendships in small groups.": "programmes.1.text",
  "2.5 – 3 yrs": "programmes.2.ages", "Pre-Nursery": "programmes.2.name", "Letters and numbers through stories, rhymes and movement.": "programmes.2.text",
  "3 – 3.5 yrs": "programmes.3.ages", "School Ready": "programmes.3.name", "Confidence, listening and a gentle bridge into Nursery.": "programmes.3.text",
  # why
  "Why parents choose us": None, "Everything a first school should be": "why.title",
  "Safe campus": "why.0.title", "CCTV in common areas, verified pick-up and trained first-aiders.": "why.0.text",
  "Caring teachers": "why.1.title", "Two adults in every room and one named teacher for your child.": "why.1.text",
  "Play-based learning": "why.2.title", "Stories, sensory play and outdoor time instead of worksheets.": "why.2.text",
  "Healthy routines": "why.3.title", "Fixed snack, rest and play times. Calm days, happy children.": "why.3.text",
  "Small groups": "why.4.title", "A teacher to child ratio of 1:8 so every child is noticed.": "why.4.text",
  "Daily updates": "why.5.title", "Photos and a short note from the day, sent to parents.": "why.5.text",
  # day
  "A day at school": None, "Short, rhythmic and never rushed": "day.title",
  "9:00": "day.0.time", "Hello circle": "day.0.title", "Song, names and a feelings check.": "day.0.text",
  "9:30": "day.1.time", "Free play": "day.1.title", "Blocks, sand, dress-up.": "day.1.text",
  "10:15": "day.2.time", "Snack time": "day.2.title", "Hand wash and tiffin together.": "day.2.text",
  "11:00": "day.3.time", "Story & music": "day.3.title", "Picture book, rhymes, dance.": "day.3.text",
  "11:45": "day.4.time", "Goodbye song": "day.4.title", "Hugs and a warm handover.": "day.4.text",
  # notices
  "Notice board": None, "What is happening at school": "notices.title", "4 notices": "notices.count",
  "12": "notices.0.day", "Admissions open house": "notices.0.title", "Meet teachers and see the classrooms. Sample notice.": "notices.0.text",
  "26": "notices.1.day", "Republic Day celebration": "notices.1.title", "Wear saffron, white or green. Sample notice.": "notices.1.text",
  "08": "notices.2.day", "Parent circle": "notices.2.title", "Morning talk on sleep and toilet learning. Sample notice.": "notices.2.text",
  "21": "notices.3.day", "Annual sports day": "notices.3.title", "Fun races for every age group. Sample notice.": "notices.3.text",
  "Read": None,
  "Festival": "events.0.tag", "Diwali celebration": "events.0.title", "Diyas, rangoli and sweets with parents.": "events.0.text",
  "Sports": "events.1.tag", "Little runners, big cheers.": "events.1.text",
  "Learning": "events.2.tag", "Book week": "events.2.title", "Story corners and a book swap.": "events.2.text",
  # facilities strip
  "Reading corner": "facilities.0.title", "Garden": "facilities.1.title", "Sand and water": "facilities.2.title",
  "CCTV": "facilities.3.title", "Sick room": "facilities.4.title",
  # team
  "Our team": None, "Teachers who kneel down to say hello": "team.title", "Sample names. Replace with your own staff and photos.": "team.lead",
  "AS": "team.0.initials", "Anita Sharma": "team.0.name", "Head of school": "team.0.role",
  "RM": "team.1.initials", "Ritu Mehra": "team.1.name", "Pre-Nursery teacher": "team.1.role",
  "PK": "team.2.initials", "Priya Kapoor": "team.2.name", "Playgroup teacher": "team.2.role",
  "SV": "team.3.initials", "Sunita Verma": "team.3.name", "Activity coach": "team.3.role",
  # faq
  "FAQ": None, "Questions parents often ask": "faq.title", "Cannot find your answer? Call us or send an enquiry.": None,
  "What age can my child join?": "faq.0.q", "Children from 1.5 years can join Playgroup. Pre-Nursery starts at 2.5 years.": "faq.0.a",
  "Can I stay with my child on the first days?": "faq.1.q", "Yes. We plan short first days with a parent nearby until your child feels ready.": "faq.1.a",
  "What should my child bring?": "faq.2.q", "A water bottle, a small tiffin, a spare set of clothes and a favourite comfort toy.": "faq.2.a",
  "Is there transport?": "faq.3.q", "Sample answer. Replace with your school's transport details.": "faq.3.a",
  # gallery
  "Photo gallery": None, "Moments from our classrooms": "gallery.title", "Sample photos. Upload your own from the DronaIQ site editor.": None,
  # admission steps
  "Joining us takes four easy steps": "steps.title",
    # contact
  "Come and say hello": None, "Visit the campus, meet the teachers and see a class in action.": None,
  "12 Garden Road, Your City (sample address)": "contact.address", "+91 00000 00000": "contact.phone",
  "hello@example.in": "contact.email", "Mon to Sat, 8:30am to 4:00pm": "contact.hours",
  "Admission enquiry": None, "Request a call back": None,
  "1.5 – 2 years": "ages.0", "2 – 2.5 years": "ages.1", "2.5 – 3 years": "ages.2", "3 – 3.5 years": "ages.3",
  # footer
  "Sample school used for the DronaIQ pre-nursery template.": "tagline",
  "Template by DronaIQ. All names, events and text are placeholders.": "fine",
}
