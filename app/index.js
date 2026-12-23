import fetch from 'node-fetch';
import { open,rename } from 'fs/promises';
import { Command } from 'commander/esm.mjs';
import { stat } from 'fs/promises';
import { setTimeout as delay } from 'timers/promises';

// In a container this runs as process 1, and Linux ignores SIGTERM for process 1
// unless the program handles it. Aborting (rather than calling process.exit) cuts
// short a wait or download but lets a file write that has already started finish.
const shutdown = new AbortController();

for(const name of ['SIGTERM','SIGINT']) {
  process.once(name, () => {
    console.log(`received ${name}, shutting down`);
    shutdown.abort();
  });
}

async function sleep(ms) {
  try {
    await delay(Number(ms), undefined, { signal: shutdown.signal });
  }
  catch(e) {
    if(!shutdown.signal.aborted) throw e;
  }
}

async function get(url) {
  try {
    const response = await fetch(url, { signal: shutdown.signal });
    const body = await response.text();

    // fetch only fails on network errors, so an error page has to be rejected here
    // or it would be saved over the good file.
    if(!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
  
    return Buffer.from(body,"utf-8");
  }
  catch(e) {
    if(!shutdown.signal.aborted) console.log(`failed to fetch ${url}: ${e}`);
    return null;
  }
}

async function store(buffer,filename) {
  let handle;

  try {
    handle = await open(filename,'w');

    await handle.writeFile(buffer);
  }
  catch(e) {
    console.log(`failed to store url in ${filename}: ${e}`);
  }

  if(handle != null) await handle.close();
}

async function same(buffer,filename) {
  let isSame = false;
  let handle;

  if(buffer == null || filename == null) return false;
  try {
    handle = await open(filename,'r');

    let buffer2 = await handle.readFile();

    isSame = buffer.equals(buffer2);
  }
  catch(e) {
    console.log(`failed to compare url with ${filename}: ${e}`);
  }
  if(handle != null) await handle.close();
  return isSame;
}

async function check(url,filename,previousBuffer) {
  let buffer = await get(url);

  if(buffer != null) {
    console.log(`retrieved ${url}`);

    if(previousBuffer != null) {
      if(!await same(buffer,filename)) {
        let newFilename = filename + '.new';
  
        console.log(`storing ${url} in file ${newFilename}`);
        await store(buffer,newFilename);
        console.log(`mv ${newFilename} to ${filename}`);
        await rename(newFilename,filename);
      }
    }
    else {
      console.log(`storing ${url} in file ${filename}`);
      await store(buffer,filename);
    }
  }
  return buffer;
}

async function main(program) {
  let url = program.args[0];
  let filename = program.args[1]
  let options = program.opts();
  let interval = options.interval;

  if(interval == null && process.env.FETCH_INTERVAL != null) interval = process.env.FETCH_INTERVAL;
  if(interval == null) interval = 5000;
  if(url == null && process.env.FETCH_URL != null) url = process.env.FETCH_URL;
  if(filename == null && process.env.FETCH_FILE != null) filename = process.env.FETCH_FILE;

  console.log(`(${url},${filename},${interval})`);

  if(url != null && filename != null) {
    let previousBuffer;

    try {
      let status = await stat(filename);

      if(status.isFile()) {
        let handle = await open(filename,'r');
        previousBuffer = await handle.readFile();
        handle.close();
      }
    }
    catch(e) {
      if(e.code != 'ENOENT') console.log(`failed to precheck ${filename}: ${e}`);
    }

    if(previousBuffer != null) console.log(`comparing with pre-existing file ${filename}`);
    while(!shutdown.signal.aborted) {
      let buffer = await check(url,filename,previousBuffer); 

      if(buffer != null) {
        previousBuffer = buffer;
        await sleep(interval);
      }
      else await sleep(5000);
    }
  }
  else program.help();
}
 
const program = new Command();

program
  .option('-i, --interval <interval>', 'interval between checks')
  .usage('[options] <url> <filename>')
  .parse(process.argv);

await main(program);
