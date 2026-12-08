//Framework for the modules used in pm

export class MyElement {
    /**
     * MyElement is an base-class for creation and handling of
     * HTML elemnts, hopefully to make other parts of the code more readable!
     * @param {HTMLElement | MyElement} parent 
     * @param {string} tag 
     */
    constructor(parent, tag) {
        this.element = document.createElement(tag)

        const parentElement = parent instanceof MyElement ? parent.element : parent;
        if (parentElement) parentElement.appendChild(this.element);
    }

    /**
     * childListAppend is named because it can be used
     * to append more than one
     * child - it works like a normal function call
     * with the children as params
     * @param  {...HTMLElement} children 
     */
    childListAppend(...children) {
        children.forEach(child => {
            this.element.appendChild(child)
        });
    }

    /**
     * This adds a classname to the element
     * @param {string} name
     */
    set class(name) {
        this.element.classList.add(name);
    }

    /**
      * This returns a string of all the classes of the element
      */
    get class() {
        return this.element.className;
    }

    /**
      * Sets the id of the element
      * @param {string} idName
      */
    set id(idName) {
        this.element.id = idName;
    }

    /**
      * Gets the id of the element
      */
    get id() {
        return this.element.id;
    }

    /**
      * Uses html appendChild in a setter
      * @param {HTMLElement} child
      */
    set append(child) {
        this.element.appendChild(child);
    }

    /**
      * Uses html prepend in a setter
      * @param {HTMLElement} child
      */
    set prepend(child) {
        this.element.prepend(child);
    }
}


class Div extends MyElement {
    /**
     * Used to create a div element, takes parent as an argument
     * @param {HTMLElement | MyElement} parent 
     */
    constructor(parent) {
        super(parent, "div")
    }

    /**
     * 
     * @param {Node} param 
     */
    contains(param) {
        return this.element.contains(param)
    }
}
