'use strict';

// The anchor, discussion and review state belong to the source. The rectangle
// is an ordinary canvas object so that files, rich text, containers and line
// endpoints have exactly one owner. The two halves share a stable identity.
window.NoteCommentShapes = class {
  constructor(cm) {
    this.cm=cm;
    this.c=cm.canvas;
    this.removed=new Set();
    this.positions=new WeakMap();
  }

  // Anchoring a comment to a line that follows that very comment creates
  // a feedback loop. Include descendants and nested annotations in the test.
  followers(root) {
    const byId=new Map(this.c.objects.map(item=>[item.id,item]));
    const queue=new Set([root]);
    for(const item of queue){
      for(const child of item.comments??[]){
        const shape=byId.get(child.id);
        if(shape)queue.add(shape);
      }
      for(const layer of item.container?.layers??[])for(const o of layer.objects)queue.add(o);
    }
    return new Set([...queue].map(o=>o.id));
  }

  // Loading an older note materializes the missing rectangles in memory.
  // The native file is written only by the usual Save/Save As commands.
  sync(note,entries) {
    if(!note)return;
    const objects=new Map(), byId=new Map(), c=this.c;
    for(const page of note.pages)for(const layer of c.containers.allLayers(page)){
      for(const o of layer.objects){
        objects.set(o.id,o);
        if(o.commentId)byId.set(o.commentId,{layer,o});
      }
    }
    const seen=new Set();
    for(const e of entries){
      const {comment:v,layer}=e;
      if(!v.anchor || !v.lastBounds || !Number.isFinite(v.dx)||!Number.isFinite(v.dy))continue;
      if(!v.id || seen.has(v.id) || (objects.has(v.id)&&!byId.has(v.id)))v.id=newId();
      seen.add(v.id);
      const k=e.object?.displayScale||1;
      let pair=byId.get(v.id);
      if(!pair){
        const o={id:v.id,commentId:v.id,type:'roundedRectangle',exactBounds:true,
          x:v.lastBounds.x+v.dx*k,y:v.lastBounds.y+v.dy*k,
          width:(v.width||214)*k,height:(v.height||79)*k,
          fontSize:(v.fontSize||16)*k,strokeWidth:(v.strokeWidth||1.6)*k,
          text:v.text??'',textColor:v.textColor||'#442e1c',stroke:v.stroke||'#ad571f',fill:v.fill||'#fffaf0'};
        if(k!==1)o.displayScale=k;
        layer.objects.push(o);
        byId.set(v.id,{o,layer});
        continue;
      }
      const {o}=pair;
      if(layer!==pair.layer && !c.containers.layersOf([o]).includes(layer)){
        pair.layer.objects=pair.layer.objects.filter(item=>item!==o);
        layer.objects.push(o);
        pair.layer=layer;
      }
      if(v.text!==o.text){
        v.text=o.text??'';
        v.checked=false;
        v.updated=new Date().toISOString();
      }
      // Preserve the old review summary fields used by other readers.
      Object.assign(v,{width:o.width/k,height:o.height/k,fontSize:(o.fontSize||16)/k,
        strokeWidth:(o.strokeWidth||1.6)/k,textColor:o.textColor,stroke:o.stroke,fill:o.fill});
    }
    // A partial import can omit the original source. Keep all content usable.
    for(const [id,{o}] of byId)if(!seen.has(id))delete o.commentId;
  }

  // The management panel can edit the discussion even while the rectangle
  // shows an attachment. Preserve formatting outside the edited span.
  writeText(v,text) {
    const o=this.c.getObject(v.id);
    if(o?.commentId && o.text!==text){
      const old=o.text||'';
      let from=0, suffix=0;
      while(from<old.length && old[from]===text[from])from++;
      while(suffix<Math.min(old.length,text.length)-from &&
        old[old.length-suffix-1]===text[text.length-suffix-1])suffix++;
      if(o.richText)richText.save(o,richText.replace(richText.load(o),
        {from,to:old.length-suffix},{text:text.slice(from,text.length-suffix)}));
      else o.text=text;
    }
    Object.assign(v,{text,checked:false,updated:new Date().toISOString()});
  }

  // Return true only if a second canvas paint is needed. Scrolling or moving
  // the source updates the projection, never the source-relative offset.
  place(o,v,mark,k) {
    const last=this.positions.get(o);
    // DOM text bounds have subpixel rounding. Inspection at a different
    // zoom must not drift a rectangle or shift its children on every visit.
    const differs=(a,b)=>Math.abs(a-b)>.02/(this.c.viewport.zoom||1);
    const manual=o.commentPlaced || last && (differs(o.x,last.x)||differs(o.y,last.y));
    if(manual){
      v.dx=(o.x-mark.x)/k;v.dy=(o.y-mark.y)/k;
      delete o.commentPlaced;
    }
    let repaint=false;
    if(last && last.k!==k && o.width===last.width && o.height===last.height){
      const ratio=k/last.k;
      for(const key of ['width','height','strokeWidth','fontSize'])if(o[key])o[key]*=ratio;
      o.displayScale=(o.displayScale||1)*ratio;
      if(o.richText){
        o.richText=structuredClone(o.richText);
        for(const r of o.richText.runs??[])if(r.style?.fontSize)r.style.fontSize*=ratio;
        if(o.richText.defaults?.fontSize)o.richText.defaults.fontSize*=ratio;
      }
      repaint=true;
    }
    const x=mark.x+v.dx*k,y=mark.y+v.dy*k;
    if(differs(o.x,x)||differs(o.y,y)){
      o.x=x;o.y=y;repaint=true;
    }
    this.positions.set(o,{x:o.x,y:o.y,k,width:o.width,height:o.height});
    return repaint;
  }

  // A deleted source may leave an orphan for review. Explicitly removing
  // the comment itself must never resurrect that comment as an orphan.
  beforeRemoval(ids){
    for(const e of this.cm.entries()){
      if(!ids.has(e.comment.id))continue;
      this.removed.add(e.comment.id);
      const owner=e.object??e.layer;
      owner.comments=owner.comments.filter(v=>v!==e.comment);
      if(!owner.comments.length)delete owner.comments;
    }
  }
};
