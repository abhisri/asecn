/** Math0's private Z3 instance: native reference destruction must not race
 * asynchronous solver work. No dependency/global finalizer is replaced.
 * High-level Z3 finalizers dispatch these methods on the same low-level object.
 */
export class NativeLifetime {
  private active=false;
  private pending:(()=>void)[]=[];
  private poison:Error|null=null;
  private deferred=0;
  private drained=0;
  private maxPending=0;
  constructor(private readonly api:Record<string,any>) {
    const names=['dec_ref','solver_dec_ref','model_dec_ref','del_context'];
    // Validate all before installing any wrapper. Unsupported binding fails
    // initialization; there is no fallback to an unprotected native context.
    if(names.some(n=>typeof api[n]!=='function'))throw Error('MATH0-NATIVE-LIFETIME-API');
    for(const name of names){const destroy=api[name];
      api[name]=(...args:unknown[])=>{
        const release=()=>{destroy.apply(api,args);};
        if(this.active||this.poison){this.pending.push(release);this.deferred++;this.maxPending=Math.max(this.maxPending,this.pending.length);return;}
        try{release();}catch(e){throw this.fail(e);}
      };
    }
  }
  /** Fatal failure anywhere in the owning transaction, not only check/release.
   * First cause wins; queued native references are held until process exit. */
  fail(cause:unknown):Error {
    if(this.poison===null)this.poison=cause instanceof Error?cause:Error(String(cause));
    return this.poison;
  }
  assertUsable():void {if(this.poison)throw this.poison;}
  async check<T>(operation:()=>Promise<T>):Promise<T> {
    this.assertUsable();if(this.active)throw Error('MATH0-NATIVE-CHECK-OVERLAP');
    this.active=true;
    let value:T|undefined,failure:Error|null=null;
    try{value=await operation();}catch(e){failure=e instanceof Error?e:Error(String(e));}
    this.active=false;
    // On native failure do not keep operating on a possibly damaged context.
    // Keep outstanding references until process exit and refuse subsequent work.
    if(failure)throw this.fail(failure);
    this.assertUsable();
    while(this.pending.length){const release=this.pending.shift()!;
      try{release();this.drained++;}catch(e){throw this.fail(e);}
    }
    return value as T;
  }
  /** Diagnostics only; not budget, score or authority. */
  snapshot(){return Object.freeze({active:this.active,pending:this.pending.length,deferred:this.deferred,drained:this.drained,maxPending:this.maxPending,poisoned:this.poison!==null});}
}
