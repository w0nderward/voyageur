// Virtual journeys: the distance you cover moves you along a famous route, with a postcard at each stop.
// Waypoint distances are approximate. Runs, walks and hikes count in full and rides a third, since a ride goes further.
export const ROUTES = {
  camino: {
    name: 'Camino de Santiago', where: 'Spain', km: 780, blurb: 'The French Way, from the Pyrenees to the cathedral in Santiago de Compostela.',
    points: [
      [0, 'Saint-Jean-Pied-de-Port', 'You set off from a little French town at the foot of the Pyrenees, the classic start of the pilgrimage.'],
      [25, 'Roncesvalles', 'Over the mountains and into Spain. Pilgrims have rested at this monastery for centuries.'],
      [68, 'Pamplona', 'The city of the running of the bulls. The route winds through its old town.'],
      [155, 'Logroño', 'Wine country begins here, in La Rioja.'],
      [295, 'Burgos', 'A great Gothic cathedral, and the start of the high, wide plains called the Meseta.'],
      [475, 'León', 'A lively city with a stained glass cathedral. More than halfway there.'],
      [630, 'O Cebreiro', 'A mountain village of stone huts, and your first taste of green Galicia.'],
      [669, 'Sarria', 'Only about 110 km left. Many pilgrims start here.'],
      [780, 'Santiago de Compostela', 'You arrived at the cathedral square. Buen Camino!'],
    ],
  },
  jmt: {
    name: 'John Muir Trail', where: 'California, USA', km: 340, blurb: 'From Yosemite Valley over the High Sierra to the top of Mount Whitney.',
    points: [
      [0, 'Happy Isles, Yosemite', 'You start in Yosemite Valley beside the Merced River, under granite walls.'],
      [37, 'Tuolumne Meadows', 'A wide alpine meadow ringed by domes and peaks.'],
      [70, 'Reds Meadow', 'Near Devils Postpile, where basalt columns stand like organ pipes.'],
      [185, 'Muir Pass', 'A stone hut stands at the pass among lakes and bare granite.'],
      [290, 'Forester Pass', 'The highest pass on the trail, over 13,000 feet.'],
      [340, 'Mount Whitney', 'The summit of the highest peak in the lower 48 states.'],
    ],
  },
  tmb: {
    name: 'Tour du Mont Blanc', where: 'France, Italy and Switzerland', km: 170, blurb: 'A loop around the Mont Blanc massif through three countries.',
    points: [
      [0, 'Les Houches', 'You set off in the Chamonix valley with Mont Blanc above you.'],
      [35, 'Col du Bonhomme', 'A high pass with big views, and the first real climb of the loop.'],
      [70, 'Courmayeur', 'You cross into Italy and reach a mountain town below the south face of the massif.'],
      [105, 'Col Ferret', 'The border pass into Switzerland.'],
      [125, 'Champex-Lac', 'A quiet Swiss lake village.'],
      [150, 'Col de Balme', 'Back in France, with the Chamonix valley spread out below.'],
      [170, 'Les Houches', 'The loop is closed. You went all the way around Mont Blanc.'],
    ],
  },
  at: {
    name: 'Appalachian Trail', where: 'Georgia to Maine, USA', km: 3525, blurb: 'The long one: 14 states along the Appalachian mountains.',
    points: [
      [0, 'Springer Mountain, Georgia', 'The southern end, with a bronze plaque on a rock.'],
      [265, 'Fontana Dam', 'The gateway to the Great Smoky Mountains.'],
      [755, 'Damascus, Virginia', 'Trail Town USA, with the Virginia Creeper trail through the middle of it.'],
      [1150, 'McAfee Knob', 'One of the most photographed ledges on the trail.'],
      [1650, 'Harpers Ferry', 'The unofficial halfway region and the headquarters of the Appalachian Trail Conservancy.'],
      [2080, 'Delaware Water Gap', 'You cross into New Jersey along a river gorge.'],
      [3050, 'White Mountains, New Hampshire', 'Above the trees in the Presidential Range, with some of the roughest weather in the country.'],
      [3525, 'Katahdin, Maine', 'The northern end, at the top of Mount Katahdin. You did the whole trail.'],
    ],
  },
};
export const ROUTE_LIST = Object.entries(ROUTES).map(([id, r]) => ({ id, name: r.name, where: r.where, km: r.km, blurb: r.blurb }));
const WEIGHT = { run: 1, walk: 1, hike: 1, ride: 1 / 3 };

// Where the person is on their route. `acts` are sorted by start; only those on or after `start` count.
export function tripProgress(trip, acts) {
  const route = trip && ROUTES[trip.route];
  if (!route) return null;
  const total = route.km * 1000;
  let done = 0;
  const arrived = new Map();
  for (const a of acts) {
    if (a.local_date < trip.start || !WEIGHT[a.sport] || !(a.distance_m > 0)) continue;
    done += a.distance_m * WEIGHT[a.sport];
    for (const [km] of route.points) if (!arrived.has(km) && done >= km * 1000) arrived.set(km, a.local_date);
  }
  const doneM = Math.min(total, Math.round(done));
  const points = route.points.map(([km, name, card]) => ({ km, name, card, date: km === 0 ? trip.start : arrived.get(km) || null }));
  const next = points.find((p) => !p.date);
  return {
    id: trip.route, name: route.name, where: route.where, km: route.km, start: trip.start, done_m: doneM, total_m: total, finished: doneM >= total,
    points, next: next ? { name: next.name, left_m: Math.round(next.km * 1000 - done) } : null,
  };
}
