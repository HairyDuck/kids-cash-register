# How a £9 barcode scanner turned a Christmas present into a real working till

My toddler got a wooden toy till for Christmas. Its barcode reader did exactly one thing: it beeped. She absolutely loved it.

I was off over Christmas, and a thought crept in. I studied computer science. I'm a software engineer. Surely we could do better than a beep. And with AI-assisted "vibe coding", a side project like this felt very doable in the time I had off.

## A £9 scanner and a touchscreen laptop

I went on eBay and bought a second-hand Symbol barcode scanner for £9. It arrived two days later.

For now, I'm building and testing it on my touchscreen laptop. The plan is to move it onto a Raspberry Pi 5 from an old cyberdeck project, with its own touchscreen.

## From beep to a proper shop

Now, when a child scans something from the kitchen cupboard, the till looks up the real product. A photo appears, a voice says its name, and it drops into a colourful basket. They can pay with big on-screen coins or a printed shop card, and every sale ends with confetti and a "Thank you!"

It's designed for small children first. By default, payments always go through, prices are whole pounds, and anything the till doesn't recognise becomes a mystery item. As children get older, parents can switch on card balances, exact cash and proper change.

## What's next

I'd love to turn this into a full till for her. These ideas are top of the list:

- **A Raspberry Pi and touchscreen**, so the till has a home of its own.
- **RFID credit cards.** The cards use printed barcodes for now, but tapping to pay like grown-ups do would be much better.
- **A 3D-printed case** to hold it all together as a proper till.

I'm not much of a 3D modeller, so I've made a [space for the community](../hardware/README.md) to share printable cases, stands and other parts. Hopefully a whole ecosystem grows around it.

## Built to share

I've open-sourced Kids Cash Register so other families can have a go. You don't need much kit. A cheap barcode scanner and something like an old all-in-one PC with a touchscreen or an old touchscreen laptop are enough, and there's a version that runs straight in the browser.

If your family builds one, or you have an idea to make it better, I'd love to hear about it.
