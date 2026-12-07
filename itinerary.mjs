import { uuid } from './security.mjs';

const isoDate=/^\d{4}-\d{2}-\d{2}$/;
function daysBetween(a,b){const x=Date.parse(`${a}T00:00:00Z`),y=Date.parse(`${b}T00:00:00Z`);return Math.round((y-x)/86400000)}
export function validateItinerary(data,request){
  if(!data||typeof data!=='object'||Array.isArray(data))throw Error('Itinerary must be a JSON object');
  for(const k of ['title','overview'])if(typeof data[k]!=='string'||!data[k].trim())throw Error(`Missing itinerary field: ${k}`);
  if(data.destination_country!==request.destination_country||data.start_date!==request.arrival_date||data.end_date!==request.departure_date)throw Error('Itinerary destination and dates must match the request');
  const reqCities=JSON.parse(request.cities_json);if(!Array.isArray(data.cities)||!data.cities.length||data.cities.some(c=>typeof c!=='string'||!reqCities.some(r=>r.toLowerCase()===c.toLowerCase())))throw Error('Itinerary cities must be selected from the requested cities');
  const count=daysBetween(request.arrival_date,request.departure_date)+1;if(count<1||count>90)throw Error('Travel period must be 1–90 days');
  if(!Array.isArray(data.daily_itinerary)||data.daily_itinerary.length!==count)throw Error(`Itinerary must contain one entry for each of the ${count} trip dates`);
  for(let i=0;i<count;i++){
    const d=data.daily_itinerary[i],expected=new Date(Date.parse(`${request.arrival_date}T00:00:00Z`)+i*86400000).toISOString().slice(0,10);
    if(!d||d.day!==i+1||d.date!==expected)throw Error(`Day ${i+1} must use date ${expected}`);
    if(typeof d.city!=='string'||!reqCities.some(c=>c.toLowerCase()===d.city.toLowerCase()))throw Error(`Day ${i+1} city must match a requested city`);
    if(d.overnight_city!==null&&typeof d.overnight_city!=='string')throw Error(`Day ${i+1} overnight_city must be text or null`);
    for(const key of ['accommodation_note','transport_to_next'])if(d[key]!==null&&typeof d[key]!=='string')throw Error(`Day ${i+1} ${key} must be text or null`);
    if(!Array.isArray(d.activities)||d.activities.length<1||d.activities.length>10)throw Error(`Day ${i+1} must have 1–10 activities`);
    for(const a of d.activities){if(!a||typeof a.time!=='string'||typeof a.title!=='string'||typeof a.description!=='string'||typeof a.type!=='string'||!a.title.trim()||!a.description.trim())throw Error(`Day ${i+1} has an incomplete activity`)}
  }
  const cities=[...new Set(data.daily_itinerary.map(x=>x.city.toLowerCase()))];if(reqCities.some(c=>!cities.includes(c.toLowerCase())))throw Error('The itinerary must visit every city requested');
  const clean={title:data.title.trim(),destination_country:request.destination_country,start_date:request.arrival_date,end_date:request.departure_date,overview:data.overview.trim(),cities:reqCities,daily_itinerary:data.daily_itinerary.map((d,i)=>({id:d.id||uuid(),day:i+1,date:d.date,city:d.city,overnight_city:d.overnight_city||null,accommodation_note:d.accommodation_note||null,transport_to_next:d.transport_to_next||null,activities:d.activities.map(a=>({time:a.time,title:a.title,description:a.description,type:a.type}))}))};
  return clean;
}

export const itinerarySchema={type:'object',additionalProperties:false,required:['title','destination_country','start_date','end_date','overview','cities','daily_itinerary'],properties:{title:{type:'string'},destination_country:{type:'string'},start_date:{type:'string'},end_date:{type:'string'},overview:{type:'string'},cities:{type:'array',items:{type:'string'}},daily_itinerary:{type:'array',items:{type:'object',additionalProperties:false,required:['day','date','city','overnight_city','accommodation_note','transport_to_next','activities'],properties:{day:{type:'integer'},date:{type:'string'},city:{type:'string'},overnight_city:{type:['string','null']},accommodation_note:{type:['string','null']},transport_to_next:{type:['string','null']},activities:{type:'array',items:{type:'object',additionalProperties:false,required:['time','title','description','type'],properties:{time:{type:'string'},title:{type:'string'},description:{type:'string'},type:{type:'string'}}}}}}}}};

export function createManualDraft(request){const cities=JSON.parse(request.cities_json),n=daysBetween(request.arrival_date,request.departure_date)+1;return {title:`Proposed ${request.destination_country} travel itinerary`,destination_country:request.destination_country,start_date:request.arrival_date,end_date:request.departure_date,overview:`Draft outline for ${request.traveler_count} traveler(s). Add and verify daily places and activities before employee approval.`,cities,daily_itinerary:Array.from({length:n},(_,i)=>({day:i+1,date:new Date(Date.parse(`${request.arrival_date}T00:00:00Z`)+i*86400000).toISOString().slice(0,10),city:cities[Math.min(cities.length-1,Math.floor(i*Math.max(cities.length,1)/n))],overnight_city:i===n-1?null:cities[Math.min(cities.length-1,Math.floor(i*Math.max(cities.length,1)/n))],accommodation_note:null,transport_to_next:null,activities:[{time:'09:00',title:'Add a planned activity',description:'Replace this placeholder with an employee-verified activity before approval.',type:'placeholder'}]}))}}
