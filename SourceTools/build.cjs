const esbuild=require('esbuild'), path=require('path'),fs=require('fs');
const lib='../Web/lib/';
const packages=new Set();
for(const [name,entry] of [['notebook-markdown','markdown.mjs'],['source-editor','editor.mjs']]){
 const built=esbuild.buildSync({entryPoints:[entry],outfile:lib+name+'.js',target:'edge106',bundle:true,platform:'browser',minify:true,legalComments:'inline',metafile:true});
 for(const mod of Object.keys(built.metafile.inputs)){
  const id=mod.match(/^node_modules\/((?:@[^\/]+\/)?[^\/]+)/)?.[1];if(id)packages.add(id);
 }
}
const licenses=[...packages].sort().map(n=>{
 const dir='node_modules/'+n, pkg=JSON.parse(fs.readFileSync(dir+'/package.json'));
 const license=fs.readdirSync(dir).find(v=>v.toUpperCase().startsWith('LICENSE'));
 return n+' '+pkg.version+' ('+pkg.license+')\n\n'+fs.readFileSync(path.join(dir,license),'utf8').trim();
});
fs.writeFileSync(lib+'SOURCE-LICENSES.txt',licenses.join('\n\n---------------------------------------\n\n')+'\n');
console.log('Included license notices:',licenses.length);

