const QUOTES = [
  ['How we spend our days is, of course, how we spend our lives.', 'Annie Dillard, The Writing Life'],
  ['It is not that we have a short time to live, but that we waste a lot of it.', 'Seneca, On the Shortness of Life'],
  ['Confine yourself to the present.', 'Marcus Aurelius, Meditations'],
  ['It is not enough to be industrious; so are the ants. What are you industrious about?', 'Henry David Thoreau, letter to H. G. O. Blake'],
  ['Nothing is so fatiguing as the eternal hanging on of an uncompleted task.', 'William James, letter to Carl Stumpf'],
  ['Attention is the rarest and purest form of generosity.', 'Simone Weil, letter to Joë Bousquet'],
  ['The only way to do great work is to love what you do.', 'Steve Jobs, Stanford commencement address'],
];

/** Fill a <button> with a random quote, and show another on each click. */
export function setUpQuote(button) {
  let index = Math.floor(Math.random() * QUOTES.length);
  const show = () => {
    const [text, source] = QUOTES[index];
    button.replaceChildren(text, Object.assign(document.createElement('cite'), { textContent: source }));
  };
  button.title = 'Show another quote';
  button.addEventListener('click', () => {
    index = (index + 1) % QUOTES.length;
    show();
  });
  show();
}
