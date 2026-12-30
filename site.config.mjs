/* Everything you would normally change about the store lives here.
   After editing, run `npm run build` to regenerate the docs/ folder. */
export default {
  /* Placeholder. Change it here and it updates in every page and message. */
  brand: 'Brand Name',

  url: 'https://jkonyan25.github.io/Clothing-Store-Idea/',

  contact: {
    /* Same Web3Forms key as HookahByHov. These keys are public by design and
       only decide which inbox the message is delivered to. */
    web3formsKey: '4e570307-a509-43fe-b1e5-08a6c06533d3',
    inbox: 'Hookahbyhov@gmail.com',
    subject: 'Clothing store message'
  },

  /* price: a number in US dollars, or null to show "Price to be announced".
     Photos come from src/photos/, named <id>-<color>-<number>, for example
     tee-black-1.png. Add more numbers for more views. */
  products: [
    { id: 'tee', name: 'Organic Cotton T-Shirt', short: 'T-shirt', price: null },
    { id: 'hoodie', name: 'Organic Cotton Hoodie', short: 'hoodie', price: null }
  ],

  colors: [
    { id: 'black', name: 'Black' },
    { id: 'white', name: 'White' }
  ],

  /* 2XL (110-125 kg) comes from the manufacturer. The smaller sizes step down
     by the same 15 kg. Chest is the usual US body measurement for that size. */
  sizes: [
    { id: 'm', label: 'M', name: 'Medium', lb: [143, 175], kg: [65, 80], chest: '38–40' },
    { id: 'l', label: 'L', name: 'Large', lb: [176, 208], kg: [80, 95], chest: '42–44' },
    { id: 'xl', label: 'XL', name: 'X-Large', lb: [209, 242], kg: [95, 110], chest: '46–48' },
    { id: '2xl', label: '2XL', name: '2X-Large', lb: [243, 276], kg: [110, 125], chest: '50–52' }
  ]
};
