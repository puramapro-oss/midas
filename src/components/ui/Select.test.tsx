import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Select } from './Select';
let root:Root, container:HTMLDivElement;
beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);container=document.createElement('div');document.body.append(container);root=createRoot(container);});
afterEach(async()=>{await act(async()=>root.unmount());container.remove();vi.unstubAllGlobals();});
const options=[{value:'a',label:'Alpha'},{value:'b',label:'Beta indisponible',disabled:true},{value:'c',label:'Charlie'}];
const key=async(button:HTMLElement,key:string)=>{await act(async()=>button.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true})));};
it('annonce le label, navigue sans option désactivée et confirme au clavier',async()=>{
 const onChange=vi.fn();await act(async()=>root.render(<Select label="Paire" options={options} value="a" onChange={onChange}/>));const button=container.querySelector('[role="combobox"]') as HTMLButtonElement;button.focus();
 expect(document.getElementById(button.getAttribute('aria-labelledby')!)?.textContent).toBe('Paire');
 await key(button,'ArrowDown');await key(button,'ArrowDown');await key(button,'Enter');expect(onChange).toHaveBeenCalledWith('c');expect(document.activeElement).toBe(button);expect(button.getAttribute('aria-expanded')).toBe('false');
});
it('gère typeahead, Home/End, Escape et sortie Tab',async()=>{
 const onChange=vi.fn();await act(async()=>root.render(<><Select options={options} placeholder="Choisir" onChange={onChange}/><input/></>));const button=container.querySelector('button')!;button.focus();await key(button,'c');expect(button.getAttribute('aria-activedescendant')).toContain('option-2');await key(button,'Home');expect(button.getAttribute('aria-activedescendant')).toContain('option-0');await key(button,'End');await key(button,'Escape');expect(onChange).not.toHaveBeenCalled();expect(button.getAttribute('aria-expanded')).toBe('false');await key(button,'ArrowDown');await act(async()=>container.querySelector('input')!.focus());expect(button.getAttribute('aria-expanded')).toBe('false');
});
it('supporte liste vide, disparition des options et erreur annoncée',async()=>{
 const onChange=vi.fn();await act(async()=>root.render(<Select options={options} onChange={onChange}/>));const button=container.querySelector('button')!;await key(button,'End');await act(async()=>root.render(<Select options={[]} onChange={onChange} error="Choix indisponible"/>));await key(button,'Enter');expect(onChange).not.toHaveBeenCalled();expect(container.querySelector('[role="alert"]')?.textContent).toBe('Choix indisponible');
});
