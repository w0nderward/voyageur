// The photos behind the sign-in card: a few places the author has been, changing slowly.
// Phones and tall windows get upright photos, wide windows get wide ones.
const PHOTOS = [
  { file: 'canoe', tall: true, place: 'Voyageurs National Park' },
  { file: 'sunset-waves', tall: true, place: 'Lake Huron · Port Austin, Michigan' },
  { file: 'halfdome', tall: true, place: 'Half Dome, Yosemite' },
  { file: 'autumn', tall: true, place: 'Bean and Bear Lake Trail · Superior Hiking Trail, near Silver Bay, Minnesota' },
  { file: 'lake-dog', tall: true, place: 'Bear Head Lake State Park, Minnesota' },
  { file: 'shore-sunset', tall: false, place: 'Lake Huron · Port Austin, Michigan' },
  { file: 'overlook', tall: false, place: 'Bean and Bear Lake Overlook · Superior Hiking Trail, near Silver Bay, Minnesota' },
  { file: 'bluff', tall: false, place: 'Petit Jean State Park, Arkansas' },
  { file: 'mountain-lake', tall: false, place: 'Rocky Mountain National Park' },
  { file: 'dusk', tall: false, place: 'Lake Huron · Port Austin, Michigan' },
];

export function loginBackdrop(h) {
  const tall = window.innerWidth / window.innerHeight < 1.15;
  const pool = PHOTOS.filter((p) => p.tall === tall);
  // The first photo is the canoe on a tall screen, then a different one each visit.
  let at = tall ? 0 : Math.floor(Math.random() * pool.length);
  const front = h('div', { class: 'login-photo on' });
  const back = h('div', { class: 'login-photo' });
  const caption = h('div', { class: 'login-caption' });
  const show = (layer) => { layer.style.backgroundImage = `url(/photos/${pool[at].file}.jpg)`; caption.textContent = pool[at].place; };
  show(front);
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    let on = front;
    let off = back;
    const timer = setInterval(() => {
      if (!front.isConnected) return clearInterval(timer);
      at = (at + 1) % pool.length;
      show(off);
      off.classList.add('on');
      on.classList.remove('on');
      [on, off] = [off, on];
    }, 9000);
  }
  return h('div', { class: 'login-backdrop', 'aria-hidden': 'true' }, back, front, caption);
}
