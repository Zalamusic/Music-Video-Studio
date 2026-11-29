// Metadata selection only. Image assets must be approved and registered separately.
export const genres = {
 'Hip-Hop & Rap':'Trap|Boom Bap|Drill|Melodic Rap|Lo-Fi Hip-Hop|Old School|Conscious Rap|Phonk',
 'R&B & Soul':'Contemporary R&B|Neo-Soul|Alternative R&B|Quiet Storm|Funk|Motown|Classic Soul',
 'Pop & K-Pop':'Dance-Pop|Synth-Pop|Electropop|Indie Pop|K-Pop|J-Pop|Teen Pop|Dream Pop',
 'Rock Metal Punk':'Alternative Rock|Indie Rock|Hard Rock|Heavy Metal|Thrash Metal|Grunge|Pop Punk|Hardcore|Shoegaze',
 'Electronic EDM':'House|Techno|Dubstep|Trance|Drum & Bass|Ambient|Jersey Club|Synthwave|Downtempo',
 'Afrobeats Reggae Caribbean':'Afrobeats|Amapiano|Afro-Fusion|Dancehall|Reggae|Soca|Dub|Ska',
 'Latin Urbano':'Reggaeton|Latin Trap|Salsa|Bachata|Merengue|Cumbia|Corridos Tumbados|Bossa Nova',
 'Country Folk Americana':'Contemporary Country|Outlaw Country|Bluegrass|Indie Folk|Americana|Singer-Songwriter|Acoustic',
 'Jazz Blues':'Bebop|Smooth Jazz|Swing|Delta Blues|Chicago Blues|Electric Blues|Jazz Fusion',
 'Classical Cinematic Score':'Baroque|Romantic|Contemporary Classical|Opera|Film Score|Orchestral|Minimalism'
};
const norm=s=>String(s||'').trim().toLowerCase();
export function selectAmbience({genre='',environment='',mood='',excludedTags=[],identityCount=6,catalog=[]}={}){
 if(!Number.isInteger(identityCount)||identityCount<1||identityCount>6)throw Error('Invalid identity count');
 const g=norm(genre), parent=Object.keys(genres).find(k=>norm(k)===g||genres[k].split('|').some(x=>norm(x)===g));
 const env=norm(environment), m=norm(mood), blocked=excludedTags.map(norm);
 return catalog.filter(a=>a.approved===true&&a.rightsVerified===true&&a.peopleFree===true&&typeof a.imageUrl==='string'&&a.imageUrl.startsWith('https://')&&(!env||norm(a.environment)===env)&&!(a.tags||[]).some(t=>blocked.includes(norm(t))))
 .map(a=>({a,score:(env?10:0)+(m&&norm(a.mood)===m?4:0)+(g&&(a.genres||[]).map(norm).includes(g)?3:0)+(parent&&(a.genres||[]).map(norm).includes(norm(parent))?2:0)}))
 .filter(x=>x.score>0).sort((a,b)=>b.score-a.score||String(a.a.id).localeCompare(String(b.a.id))).slice(0,Math.min(3,9-identityCount)).map(x=>x.a);
}
